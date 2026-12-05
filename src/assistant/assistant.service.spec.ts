import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { TasksService } from '../tasks/tasks.service';
import { AssistantService } from './assistant.service';

jest.mock('@langchain/openai', () => ({
  ChatOpenAI: jest.fn(),
}));

describe('AssistantService', () => {
  let service: AssistantService;
  const task = {
    id: 'task-1',
    title: 'Launch a portfolio website',
    description: 'Publish a responsive portfolio',
    priority: 'HIGH',
  };
  const proposal = {
    steps: [
      { title: 'Draft project content', description: 'Write concise case studies.', priority: 'HIGH' },
      { title: 'Build the responsive pages', description: 'Implement the portfolio UI.', priority: 'MEDIUM' },
    ],
  };
  const invoke = jest.fn();
  const findOne = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    invoke.mockResolvedValue(proposal);
    findOne.mockResolvedValue(task);
    const { ChatOpenAI } = require('@langchain/openai');
    ChatOpenAI.mockImplementation(() => ({
      withStructuredOutput: jest.fn(() => ({ invoke })),
    }));

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssistantService,
        { provide: ConfigService, useValue: { get: jest.fn((key, fallback) => key === 'OPENAI_API_KEY' ? 'test-key' : fallback) } },
        { provide: TasksService, useValue: { findOne } },
      ],
    }).compile();
    service = moduleRef.get(AssistantService);
  });

  it('creates a structured proposal using only the signed-in user task', async () => {
    await expect(service.breakdown('user-1', 'task-1')).resolves.toEqual(proposal);
    expect(findOne).toHaveBeenCalledWith('user-1', 'task-1');
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][0][1].content).toContain(task.title);
  });

  it('does not call the model when the task is not owned by the user', async () => {
    const { NotFoundException } = require('@nestjs/common');
    findOne.mockRejectedValueOnce(new NotFoundException('Task not found'));

    await expect(service.breakdown('user-2', 'task-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(invoke).not.toHaveBeenCalled();
  });
});
