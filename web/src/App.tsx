import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUpRight, Check, CheckCheck, ChevronDown, Circle, Command,
  CornerDownLeft, LoaderCircle, LogOut, Plus, Search,
  Send, Sparkles, Trash2, X,
} from 'lucide-react';

type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH';
type Task = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  createdAt: string;
};
type ProposedStep = { title: string; description: string; priority: TaskPriority };
type BreakdownProposal = { task: Task; steps: ProposedStep[] };
type AuthResponse = { accessToken: string; tokenType: string };
type ChatMessage = { role: 'assistant' | 'user'; content: string };

const tokenKey = 'taskflow-token';
const todayLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric',
}).format(new Date()).toUpperCase();
const statusNames: Record<TaskStatus, string> = {
  TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done',
};

async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? 'Something went wrong. Try again.');
  }
  return response.status === 204 ? undefined as T : response.json();
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey) ?? '');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [search, setSearch] = useState('');
  const [showNewTask, setShowNewTask] = useState(false);
  const [breakdownProposal, setBreakdownProposal] = useState<BreakdownProposal | null>(null);
  const [breakdownBusyId, setBreakdownBusyId] = useState('');
  const [chat, setChat] = useState<ChatMessage[]>([
    { role: 'assistant', content: 'Hi, I’m your planning partner. Ask me to organize your day or make a change to your tasks.' },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [userEmail, setUserEmail] = useState(() => localStorage.getItem('taskflow-email') ?? '');

  async function loadTasks(authToken = token) {
    setLoading(true);
    setError('');
    try {
      const result = await request<{ items: Task[] }>('/tasks?limit=100', authToken);
      setTasks(result.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load tasks.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) void loadTasks(token);
  }, [token]);

  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const matchesStatus = filter === 'ALL' || task.status === filter;
    const matchesSearch = `${task.title} ${task.description ?? ''}`.toLowerCase().includes(search.toLowerCase());
    return matchesStatus && matchesSearch;
  }), [filter, search, tasks]);

  const counts = {
    open: tasks.filter((task) => task.status !== 'DONE').length,
    done: tasks.filter((task) => task.status === 'DONE').length,
    high: tasks.filter((task) => task.priority === 'HIGH' && task.status !== 'DONE').length,
  };

  function signOut() {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem('taskflow-email');
    setToken('');
    setTasks([]);
    setUserEmail('');
  }

  async function createTask(title: string, priority: TaskPriority, dueDate: string) {
    try {
      await request<Task>('/tasks', token, {
        method: 'POST',
        body: JSON.stringify({ title, priority, ...(dueDate ? { dueDate: new Date(`${dueDate}T12:00:00`).toISOString() } : {}) }),
      });
      setShowNewTask(false);
      await loadTasks();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create task.');
    }
  }

  async function changeStatus(task: Task, status: TaskStatus) {
    try {
      const updated = await request<Task>(`/tasks/${task.id}`, token, {
        method: 'PATCH', body: JSON.stringify({ status }),
      });
      setTasks((current) => current.map((item) => item.id === task.id ? updated : item));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update task.');
    }
  }

  async function deleteTask(task: Task) {
    try {
      await request<void>(`/tasks/${task.id}`, token, { method: 'DELETE' });
      setTasks((current) => current.filter((item) => item.id !== task.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete task.');
    }
  }

  async function breakdownTask(task: Task) {
    setBreakdownBusyId(task.id);
    setError('');
    try {
      const proposal = await request<{ steps: ProposedStep[] }>('/assistant/breakdown', token, {
        method: 'POST',
        body: JSON.stringify({ taskId: task.id }),
      });
      setBreakdownProposal({ task, steps: proposal.steps });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not break down this task.');
    } finally {
      setBreakdownBusyId('');
    }
  }

  async function createProposedTask(step: ProposedStep) {
    try {
      await request<Task>('/tasks', token, {
        method: 'POST',
        body: JSON.stringify({
          title: step.title,
          description: step.description,
          priority: step.priority,
        }),
      });
      await loadTasks();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create the proposed task.');
      return false;
    }
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const message = chatInput.trim();
    if (!message || chatBusy) return;
    setChat((current) => [...current, { role: 'user', content: message }]);
    setChatInput('');
    setChatBusy(true);
    try {
      const response = await request<{ reply: string }>('/assistant/chat', token, {
        method: 'POST', body: JSON.stringify({ message }),
      });
      setChat((current) => [...current, { role: 'assistant', content: response.reply }]);
      await loadTasks();
    } catch (caught) {
      setChat((current) => [...current, {
        role: 'assistant',
        content: caught instanceof Error ? caught.message : 'I could not reach the assistant.',
      }]);
    } finally {
      setChatBusy(false);
    }
  }

  if (!token) {
    return <AuthScreen onAuthenticated={(auth, email) => {
      localStorage.setItem(tokenKey, auth.accessToken);
      localStorage.setItem('taskflow-email', email);
      setUserEmail(email);
      setToken(auth.accessToken);
    }} />;
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="Taskflow home">
          <span className="brand-mark"><CheckCheck size={18} strokeWidth={2.5} /></span>
          <span>taskflow<span className="brand-ai">/ai</span></span>
        </a>
        <div className="topbar-center"><span className="live-dot" /> WORKSPACE <span className="topbar-divider">/</span> MY TASKS</div>
        <div className="profile-area">
          <span className="profile-avatar">{userEmail.slice(0, 1).toUpperCase() || 'U'}</span>
          <span className="profile-email">{userEmail}</span>
          <button className="icon-button" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
        </div>
      </header>

      <section className="workspace">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">{todayLabel}</p>
            <h1>Make room for <span>great work.</span></h1>
            <p className="heading-note">A clear view of what matters, with a little help from AI.</p>
          </div>
          <button className="primary-button" onClick={() => setShowNewTask(true)}><Plus size={17} /> New task</button>
        </div>

        <section className="stat-row" aria-label="Task summary">
          <SummaryStat label="Open tasks" value={counts.open} icon={<Circle size={16} />} tone="green" />
          <SummaryStat label="Completed" value={counts.done} icon={<Check size={17} />} tone="blue" />
          <SummaryStat label="High priority" value={counts.high} icon={<ArrowUpRight size={17} />} tone="orange" />
        </section>

        <div className="content-grid">
          <section className="task-section">
            <div className="section-title-row">
              <div><p className="eyebrow">YOUR WORK</p><h2>Tasks <span className="count-badge">{filteredTasks.length}</span></h2></div>
              <button className="text-button" onClick={() => void loadTasks()}><ArrowDown size={15} /> Refresh</button>
            </div>
            <div className="task-toolbar">
              <div className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></div>
              <div className="filter-tabs" role="group" aria-label="Filter tasks">
                {(['ALL', 'TODO', 'IN_PROGRESS', 'DONE'] as const).map((value) => (
                  <button key={value} className={filter === value ? 'filter-tab active' : 'filter-tab'} onClick={() => setFilter(value)}>
                    {value === 'ALL' ? 'All' : statusNames[value]}
                  </button>
                ))}
              </div>
            </div>
            {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
            <div className="task-list">
              {loading ? <div className="empty-state"><LoaderCircle className="spin" size={22} /> Loading your tasks...</div> : null}
              {!loading && filteredTasks.length === 0 ? (
                <div className="empty-state"><span className="empty-icon"><Check size={19} /></span><strong>{search ? 'No matching tasks' : 'A clean slate.'}</strong><span>{search ? 'Try another search.' : 'Add a task or ask your AI assistant to help you plan.'}</span></div>
              ) : null}
              {!loading && filteredTasks.map((task) => <TaskRow key={task.id} task={task} onStatus={changeStatus} onDelete={deleteTask} onBreakdown={breakdownTask} breakdownBusyId={breakdownBusyId} />)}
            </div>
            <div className="task-footer"><span>Showing {filteredTasks.length} of {tasks.length} tasks</span><span>Synced just now <span className="live-dot" /></span></div>
          </section>

          <aside className="assistant-panel">
            <div className="assistant-heading">
              <span className="assistant-icon"><Sparkles size={17} /></span>
              <div><p className="eyebrow">LANGGRAPH ASSISTANT</p><h2>Plan with AI</h2></div>
              <span className="online-indicator" title="Assistant ready" />
            </div>
            <div className="assistant-context"><span>CONTEXT</span><span>{tasks.length} tasks <span className="context-separator">·</span> your workspace</span></div>
            <div className="chat-stream" aria-live="polite">
              {chat.map((message, index) => (
                <div className={`chat-message ${message.role}`} key={`${index}-${message.role}`}>
                  {message.role === 'assistant' && <span className="chat-avatar"><Sparkles size={13} /></span>}
                  <p>{message.content}</p>
                </div>
              ))}
              {chatBusy && <div className="chat-message assistant"><span className="chat-avatar"><Sparkles size={13} /></span><p className="thinking"><i /><i /><i /></p></div>}
            </div>
            <div className="suggestion-list">
              <button onClick={() => setChatInput('What should I focus on first?')}>What should I focus on first? <ArrowUpRight size={13} /></button>
              <button onClick={() => setChatInput('Help me break down my highest-priority task.')}>Break down my top priority <ArrowUpRight size={13} /></button>
            </div>
            <form className="chat-form" onSubmit={sendMessage}>
              <textarea value={chatInput} onChange={(event) => setChatInput(event.target.value)} onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(event); }
              }} placeholder="Ask your assistant..." rows={2} maxLength={4000} />
              <div className="chat-form-bottom"><span><CornerDownLeft size={12} /> to send</span><button type="submit" disabled={chatBusy || !chatInput.trim()} aria-label="Send message"><Send size={15} /></button></div>
            </form>
            <p className="ai-disclaimer">AI can make mistakes. Review changes before you rely on them.</p>
          </aside>
        </div>
      </section>

      {showNewTask && <NewTaskModal onClose={() => setShowNewTask(false)} onCreate={createTask} />}
      {breakdownProposal && <BreakdownModal
        proposal={breakdownProposal}
        onClose={() => setBreakdownProposal(null)}
        onCreate={createProposedTask}
      />}
    </main>
  );
}

function SummaryStat({ label, value, icon, tone }: { label: string; value: number; icon: React.ReactNode; tone: string }) {
  return <div className="stat-item"><span className={`stat-icon ${tone}`}>{icon}</span><span className="stat-number">{value}</span><span className="stat-label">{label}</span></div>;
}

function TaskRow({ task, onStatus, onDelete, onBreakdown, breakdownBusyId }: {
  task: Task;
  onStatus: (task: Task, status: TaskStatus) => void;
  onDelete: (task: Task) => void;
  onBreakdown: (task: Task) => void;
  breakdownBusyId: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const breakdownBusy = breakdownBusyId === task.id;
  return (
    <article className={`task-row ${task.status === 'DONE' ? 'is-done' : ''}`}>
      <button className={`task-check ${task.status === 'DONE' ? 'checked' : ''}`} title={task.status === 'DONE' ? 'Mark to do' : 'Mark complete'} onClick={() => onStatus(task, task.status === 'DONE' ? 'TODO' : 'DONE')}>
        {task.status === 'DONE' ? <Check size={14} /> : null}
      </button>
      <div className="task-main"><div className="task-title-line"><h3>{task.title}</h3>{task.priority === 'HIGH' && <span className="priority-dot" title="High priority" />}</div>
        {task.description && <p className="task-description">{task.description}</p>}
        <div className="task-meta"><span className={`status-label ${task.status.toLowerCase()}`}><span />{statusNames[task.status]}</span><span className={`priority-label ${task.priority.toLowerCase()}`}>{task.priority.toLowerCase()} priority</span>{task.dueDate && <span className="due-date">Due {new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}</div>
      </div>
      <div className="task-actions">
        <button className="icon-button" aria-label="Break down task with AI" title="Break down with AI" disabled={Boolean(breakdownBusyId)} onClick={() => onBreakdown(task)}>
          {breakdownBusy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
        </button>
        <div className="status-menu-wrap"><button className="icon-button task-menu-trigger" aria-label="Change task status" title="Change status" onClick={() => setMenuOpen((open) => !open)}><ChevronDown size={16} /></button>{menuOpen && <div className="status-menu">{(['TODO', 'IN_PROGRESS', 'DONE'] as TaskStatus[]).map((status) => <button key={status} onClick={() => { onStatus(task, status); setMenuOpen(false); }}>{statusNames[status]}</button>)}</div>}</div>
        <button className="icon-button delete-task" title="Delete task" aria-label="Delete task" onClick={() => onDelete(task)}><Trash2 size={15} /></button>
      </div>
    </article>
  );
}

function BreakdownModal({ proposal, onClose, onCreate }: {
  proposal: BreakdownProposal;
  onClose: () => void;
  onCreate: (step: ProposedStep) => Promise<boolean>;
}) {
  const [addedSteps, setAddedSteps] = useState<number[]>([]);
  const [busyIndex, setBusyIndex] = useState<number | null>(null);

  async function addStep(step: ProposedStep, index: number) {
    setBusyIndex(index);
    if (await onCreate(step)) setAddedSteps((current) => [...current, index]);
    setBusyIndex(null);
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="task-modal breakdown-modal" role="dialog" aria-modal="true" aria-labelledby="breakdown-title">
      <div className="modal-header">
        <div><p className="eyebrow">AI TASK BREAKDOWN</p><h2 id="breakdown-title">Review proposed steps</h2></div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <p className="breakdown-source">For: <strong>{proposal.task.title}</strong>. Nothing is saved until you add a step.</p>
      <ol className="breakdown-steps">
        {proposal.steps.map((step, index) => {
          const added = addedSteps.includes(index);
          const busy = busyIndex === index;
          return <li key={`${index}-${step.title}`}>
            <div className="breakdown-step-copy">
              <strong>{step.title}</strong>
              <span>{step.description}</span>
              <small>{step.priority.toLowerCase()} priority</small>
            </div>
            <button className={added ? 'secondary-button' : 'primary-button'} disabled={added || busy} onClick={() => void addStep(step, index)}>
              {busy ? <LoaderCircle className="spin" size={14} /> : added ? <Check size={14} /> : <Plus size={14} />}
              {added ? 'Added' : 'Add task'}
            </button>
          </li>;
        })}
      </ol>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Done</button></div>
    </section>
  </div>;
}

function NewTaskModal({ onClose, onCreate }: { onClose: () => void; onCreate: (title: string, priority: TaskPriority, dueDate: string) => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    await onCreate(title.trim(), priority, dueDate);
    setSaving(false);
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="task-modal" onSubmit={submit}>
      <div className="modal-header"><div><p className="eyebrow">NEW ITEM</p><h2>Create a task</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <label className="field-label">Task name<input autoFocus required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What needs to get done?" /></label>
      <div className="form-two-col"><label className="field-label">Priority<select value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></label><label className="field-label">Due date<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Create task</button></div>
    </form>
  </div>;
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (auth: AuthResponse, email: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const auth = await request<AuthResponse>(`/auth/${mode}`, '', {
        method: 'POST', body: JSON.stringify({ email, password, ...(mode === 'register' ? { name } : {}) }),
      });
      onAuthenticated(auth, email);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not authenticate.');
    } finally { setBusy(false); }
  }
  return <main className="auth-screen"><div className="auth-left"><a className="brand auth-brand" href="#home"><span className="brand-mark"><CheckCheck size={18} strokeWidth={2.5} /></span><span>taskflow<span className="brand-ai">/ai</span></span></a><div className="auth-copy"><p className="eyebrow">LESS BUSY. MORE BRILLIANT.</p><h1>Your work,<br /><span>in good order.</span></h1><p>Bring your tasks into focus. Let an AI planning partner help you move forward, one clear step at a time.</p><div className="auth-orbit"><div className="orbit-ring ring-one" /><div className="orbit-ring ring-two" /><div className="orbit-center"><Sparkles size={25} /></div><span className="orbit-label label-one">Your priorities</span><span className="orbit-label label-two">AI planning</span><span className="orbit-label label-three">Your pace</span></div></div><span className="auth-footer">A QUIETER KIND OF PRODUCTIVITY</span></div><section className="auth-right"><div className="auth-form-wrap"><span className="mobile-brand"><span className="brand-mark"><CheckCheck size={18} /></span> taskflow/ai</span><p className="eyebrow">WELCOME {mode === 'login' ? 'BACK' : 'ABOARD'}</p><h2>{mode === 'login' ? 'Sign in to your space.' : 'Start with a clear slate.'}</h2><p className="auth-subtitle">{mode === 'login' ? 'Your tasks are right where you left them.' : 'Create an account to start organizing your work.'}</p><form className="auth-form" onSubmit={submit}>{mode === 'register' && <label className="field-label">Your name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" /></label>}<label className="field-label">Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label><label className="field-label">Password<input required type="password" minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" /></label>{error && <div className="auth-error">{error}</div>}<button className="primary-button auth-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : null}{mode === 'login' ? 'Sign in' : 'Create account'}<ArrowUpRight size={16} /></button></form><p className="auth-switch">{mode === 'login' ? 'New to Taskflow?' : 'Already have an account?'} <button onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? 'Create account' : 'Sign in'}</button></p><div className="auth-security"><Command size={14} /> YOUR WORKSPACE IS PRIVATE</div></div></section></main>;
}

export default App;