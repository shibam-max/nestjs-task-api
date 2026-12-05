import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TaskPriority, TaskStatus } from '../tasks/task.entity';
import { TasksService } from '../tasks/tasks.service';

const { tool } = require('@langchain/core/tools');
const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const { ChatOpenAI } = require('@langchain/openai');
const { END, MessagesAnnotation, START, StateGraph } = require('@langchain/langgraph');
const { ToolNode } = require('@langchain/langgraph/prebuilt');
const { z } = require('zod');

@Injectable()
export class AssistantService {
  constructor(
    private readonly config: ConfigService,
    private readonly tasksService: TasksService,
  ) {}

  async breakdown(ownerId: string, taskId: string) {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException('The AI assistant is not configured');
    }

    const task = await this.tasksService.findOne(ownerId, taskId);
    const model = new ChatOpenAI({
      apiKey,
      model: this.config.get<string>('OPENAI_MODEL', 'gpt-4o-mini'),
      temperature: 0,
    });
    const breakdownSchema = z.object({
      steps: z.array(z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(2000),
        priority: z.enum(TaskPriority),
      })).min(2).max(6),
    });
    const structuredModel = model.withStructuredOutput(breakdownSchema, {
      name: 'task_breakdown',
    });
    const proposal = await structuredModel.invoke([
      new SystemMessage(
        'Break the user task into 2-6 concrete, ordered, independently actionable subtasks. ' +
        'Keep each title concise. Do not add deadlines or claim the subtasks have been saved. ' +
        'Use HIGH sparingly; use MEDIUM when the source task priority is not enough to infer urgency.',
      ),
      new HumanMessage(JSON.stringify({
        title: task.title,
        description: task.description,
        priority: task.priority,
      })),
    ]);

    return proposal;
  }

  async chat(ownerId: string, message: string): Promise<{ reply: string }> {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException('The AI assistant is not configured');
    }

    const taskTools = [
      tool(
        async ({ status }: { status?: TaskStatus }) => {
          const result = await this.tasksService.findAll(ownerId, {
            page: 1,
            limit: 50,
            ...(status ? { status } : {}),
          });
          return JSON.stringify(result.items.map(({ id, title, status, priority, dueDate }) => ({
            id,
            title,
            status,
            priority,
            dueDate,
          })));
        },
        {
          name: 'list_tasks',
          description: 'List the current user\'s tasks, optionally filtered by status.',
          schema: z.object({ status: z.enum(TaskStatus).optional() }),
        },
      ),
      tool(
        async ({ title, description, priority, dueDate }: {
          title: string;
          description?: string;
          priority?: TaskPriority;
          dueDate?: string;
        }) => {
          const task = await this.tasksService.create(ownerId, {
            title,
            ...(description ? { description } : {}),
            ...(priority ? { priority } : {}),
            ...(dueDate ? { dueDate } : {}),
          });
          return JSON.stringify({ id: task.id, title: task.title, status: task.status });
        },
        {
          name: 'create_task',
          description: 'Create a task for the current user when they explicitly ask to add or create one.',
          schema: z.object({
            title: z.string().min(1).max(200),
            description: z.string().max(2000).optional(),
            priority: z.enum(TaskPriority).optional(),
            dueDate: z.string().optional().describe('ISO 8601 date, if the user specified a due date.'),
          }),
        },
      ),
      tool(
        async ({ id, status, priority }: {
          id: string;
          status?: TaskStatus;
          priority?: TaskPriority;
        }) => {
          const task = await this.tasksService.update(ownerId, id, {
            ...(status ? { status } : {}),
            ...(priority ? { priority } : {}),
          });
          return JSON.stringify({ id: task.id, title: task.title, status: task.status, priority: task.priority });
        },
        {
          name: 'update_task',
          description: 'Update the status or priority of one of the current user\'s tasks. Get its ID from list_tasks first.',
          schema: z.object({
            id: z.string().uuid(),
            status: z.enum(TaskStatus).optional(),
            priority: z.enum(TaskPriority).optional(),
          }).refine((value: { status?: TaskStatus; priority?: TaskPriority }) => value.status || value.priority),
        },
      ),
    ];

    const model = new ChatOpenAI({
      apiKey,
      model: this.config.get<string>('OPENAI_MODEL', 'gpt-4o-mini'),
      temperature: 0,
    }).bindTools(taskTools);

    const graph = new StateGraph(MessagesAnnotation)
      .addNode('agent', async (state: any) => ({ messages: [await model.invoke(state.messages)] }))
      .addNode('tools', new ToolNode(taskTools))
      .addEdge(START, 'agent')
      .addConditionalEdges('agent', (state: any) => {
        const lastMessage = state.messages.at(-1);
        return lastMessage?.tool_calls?.length > 0 ? 'tools' : END;
      })
      .addEdge('tools', 'agent')
      .compile();

    const result = await graph.invoke({
      messages: [
        new SystemMessage(
          'You are Taskflow, a concise task planning assistant. Use task tools when needed. ' +
          'Never claim an action succeeded unless its tool returned successfully. Ask for clarification when a requested change is ambiguous. ' +
          'Dates are ISO 8601; never invent a due date or modify a task the user did not identify.',
        ),
        new HumanMessage(message),
      ],
    });
    const content = result.messages.at(-1)?.content;

    return { reply: typeof content === 'string' ? content : JSON.stringify(content ?? '') };
  }
}