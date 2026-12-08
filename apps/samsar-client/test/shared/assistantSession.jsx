import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import AssistantHome from '../../src/components/assistant/AssistantHome.jsx';
import { useProjectAssistant } from '../../src/hooks/useProjectAssistant.js';
import { useAssistantRequestGuard } from '../../src/hooks/useAssistantRequestGuard.js';

const mocks = vi.hoisted(() => ({
  user: { _id: 'owner' },
  getUserAPI: vi.fn(),
  applySavedAssistantModel: vi.fn(),
  options: [{ value: 'gpt-6.2-astra', label: 'GPT 6.2 Astra High' },
    { value: 'gpt-6.2-astra-xhigh', label: 'GPT 6.2 Astra XHigh' },
    { value: 'claude-opus-5.5', label: 'Claude Opus 5.5' },
    { value: 'claude-fable-5.2', label: 'Claude Fable 5.2' },
    { value: 'gemini-4-carbon', label: 'Gemini 4 Carbon High' },
    { value: 'gemini-4-neon', label: 'Gemini 4 Neon High' }],
}));

vi.mock('axios', () => ({ default: { post: vi.fn() } }));
vi.mock('../../src/contexts/ColorMode.jsx', () => ({ useColorMode: () => ({ colorMode: 'dark' }) }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({ useUser: () => ({ user: mocks.user, getUserAPI: mocks.getUserAPI, applySavedAssistantModel: mocks.applySavedAssistantModel }) }));
vi.mock('../../src/utils/web.jsx', () => ({ getHeaders: () => ({ headers: { Authorization: 'test-auth' } }) }));
vi.mock('../../src/hooks/useDeploymentModelAvailability.js', () => ({ useDeploymentModelAvailability: () => ({ primaryAdapterByModel: {} }) }));
vi.mock('../../src/hooks/useInferenceModelAvailability.js', () => ({
  useInferenceModelAvailability: () => ({ isStandaloneDeployment: false, isLoading: false,
    hasConfiguredInferenceModels: true, assistantModelOptions: mocks.options }),
}));

const history = [{ role: 'user', id: 'old', content: 'Old question' }, { role: 'assistant', id: 'old', content: 'Old reply' }];
const cleared = { data: { sessionDetails: { sessionMessages: [], sessionMessageGenerationPending: false } } };

beforeEach(() => {
  mocks.user = { _id: 'owner' };
  mocks.applySavedAssistantModel.mockImplementation((owner, value) => {
    if (mocks.user._id === owner) mocks.user = { ...mocks.user, selectedAssistantModel: value };
  });
  axios.post.mockReset();
  axios.post.mockResolvedValue(cleared);
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = vi.fn();
});

export function Conversation({ id = 'session-a', initialMessages = history, pending = false, subscribe = false, ...props }) {
  const { assistantRequestGuard: guard, sessionMessages: messages, setSessionMessages: setMessages,
    isAssistantQueryGenerating: generating, setIsAssistantQueryGenerating: setGenerating } = useProjectAssistant(id);
  useEffect(() => {
    setMessages(initialMessages);
    setGenerating(pending);
  }, [initialMessages, pending, setMessages, setGenerating]);
  useEffect(() => {
    if (subscribe) guard.subscribe({ url: '/assistant-stream', onSnapshot: snapshot => {
      setMessages(snapshot.sessionMessages);
      setGenerating(snapshot.sessionMessageGenerationPending);
    } });
  }, [guard, subscribe, setMessages, setGenerating]);
  return <AssistantHome sessionId={id} sessionMessages={messages} isAssistantQueryGenerating={generating}
    onSessionMessagesChange={setMessages} onAssistantQueryGeneratingChange={setGenerating}
    onSessionCleared={guard.invalidate} submitAssistantQuery={vi.fn()} {...props} />;
}

export function setSavedAssistantModel(model) {
  mocks.user = { ...mocks.user, selectedAssistantModel: model };
}

function open() { fireEvent.click(screen.getByRole('button', { name: 'Assistant', exact: true })); }
function requestClear() { fireEvent.click(screen.getByRole('button', { name: 'Clear session', exact: true })); }
function confirmClear() { fireEvent.click(screen.getByRole('button', { name: 'Clear messages', exact: true })); }

it.each([
  ['missing', {}],
  ['null', { selectedAssistantModel: null }],
  ['blank', { selectedAssistantModel: '' }],
  ['whitespace', { selectedAssistantModel: ' \t ' }],
])('defaults a %s assistant choice to Fable while preserving saved inference', (_state, preference) => {
  mocks.user = { _id: 'owner', selectedInferenceModel: 'gemini-4-carbon', ...preference };
  render(<Conversation />);
  open();
  const picker = screen.getByRole('combobox', { name: 'Assistant model', exact: true });
  expect(within(picker.closest('header')).getByText('Claude Fable 5.2')).toBeInTheDocument();
  expect(mocks.user.selectedInferenceModel).toBe('gemini-4-carbon');
  expect(axios.post.mock.calls.every(([, payload]) => !Object.hasOwn(payload, 'selectedInferenceModel'))).toBe(true);
});

it('preserves an explicit assistant model and effort independently of saved inference', () => {
  mocks.user = { _id: 'owner', selectedInferenceModel: 'gemini-4-carbon', selectedAssistantModel: 'gpt-6.2-astra-xhigh' };
  render(<Conversation />);
  open();
  const picker = screen.getByRole('combobox', { name: 'Assistant model', exact: true });
  expect(within(picker.closest('header')).getByText('GPT 6.2 Astra XHigh')).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
  expect(mocks.user.selectedInferenceModel).toBe('gemini-4-carbon');
});

it('uses an available assistant without overwriting the saved Fable preference when its provider is offline', () => {
  const configured = mocks.options;
  mocks.options = [{ value: 'gpt-6.2-astra', label: 'GPT 6.2 Astra High' }];
  try {
    mocks.user = { _id: 'owner', selectedAssistantModel: 'claude-fable-5.2' };
    render(<Conversation />);
    open();
    const picker = screen.getByRole('combobox', { name: 'Assistant model', exact: true });
    expect(within(picker.closest('header')).getByText('GPT 6.2 Astra High')).toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalled();
  } finally {
    mocks.options = configured;
  }
});

it.each([
  ['gemini-4-carbon', 'Carbon', 'Neon', 'gemini-4-neon'],
  ['gemini-4-neon', 'Neon', 'Carbon', 'gemini-4-carbon'],
])('restores %s in the popup and persists a Gemini variant change independently of inference', async (model, label, nextLabel, nextModel) => {
  mocks.user = { _id: 'owner', selectedInferenceModel: 'claude-opus-5.5-xhigh', selectedAssistantModel: model };
  render(<Conversation />);
  open();
  const picker = screen.getByRole('combobox', { name: 'Gemini model', exact: true });
  const header = picker.closest('header');
  expect(within(header).getByText(label)).toBeInTheDocument();
  expect(within(header).getAllByRole('combobox')).toHaveLength(2);
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: nextLabel }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/users/update'),
    { selectedAssistantModel: nextModel }, { headers: { Authorization: 'test-auth' } }));
  expect(within(header).getByText(nextLabel)).toBeInTheDocument();
  expect(mocks.user.selectedInferenceModel).toBe('claude-opus-5.5-xhigh');
  for (const control of within(header).getAllByRole('combobox')) {
    expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  }
});

it('uses the selected model as the header picker and retains an accessible clear action', async () => {
  render(<Conversation />);
  open();
  expect(screen.getByRole('button', { name: 'Clear session', exact: true })).toBeEnabled();
  const modelPicker = screen.getByRole('combobox', { name: 'Assistant model', exact: true });
  const header = modelPicker.closest('header');
  expect(header).not.toBeNull();
  expect(within(header).queryByText('Assistant', { exact: true })).not.toBeInTheDocument();
  expect(screen.getAllByRole('combobox')).toHaveLength(1);
  expect(modelPicker.closest('form')).toBeNull();
  expect(screen.queryByText('Get help with prompts, captions, titles, descriptions, or edits.')).not.toBeInTheDocument();
  const draft = screen.getByRole('textbox');
  fireEvent.change(draft, { target: { value: 'Keep this draft' } });
  fireEvent.keyDown(modelPicker, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: 'GPT 6.2 Astra XHigh' }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/users/update'),
    { selectedAssistantModel: 'gpt-6.2-astra-xhigh' }, { headers: { Authorization: 'test-auth' } }));
  expect(within(header).getByText('GPT 6.2 Astra XHigh')).toBeInTheDocument();
  expect(mocks.getUserAPI).not.toHaveBeenCalled();
  expect(mocks.applySavedAssistantModel).toHaveBeenCalledWith('owner', 'gpt-6.2-astra-xhigh');
  expect(screen.getByRole('textbox')).toBe(draft);
  expect(draft).toHaveValue('Keep this draft');
  expect(screen.getByText('Old reply')).toBeInTheDocument();
});

it('shows successive SSE chunks in the popup before the response stream closes', async () => {
  let controller;
  let cancelled = false;
  const body = new ReadableStream({ start(value) { controller = value; }, cancel() { cancelled = true; } });
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  }));
  const user = { id: 'live', role: 'user', content: 'Live question' };
  const send = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  const snapshot = (text, sequence) => ({ sessionMessages: [user], assistantSessionVersion: 1,
    sessionMessageGenerationPending: true, assistantStream: { queryId: 'live', text, sequence, status: 'streaming' } });
  try {
    render(<Conversation initialMessages={[user]} pending subscribe />);
    open();
    await act(async () => send('snapshot', snapshot('First words', 1)));
    await waitFor(() => expect(screen.getByText('First words')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    await act(async () => send('snapshot', snapshot('First words continue', 2)));
    await waitFor(() => expect(screen.getByText('First words continue')).toBeInTheDocument());
    expect(screen.queryByText('First words', { exact: true })).not.toBeInTheDocument();
    await act(async () => {
      send('snapshot', { ...snapshot('', 3), sessionMessageGenerationPending: false,
        sessionMessages: [user, { id: 'live', role: 'assistant', content: 'Final reply' }],
        assistantStream: { queryId: 'live', sequence: 3, status: 'completed' } });
      send('settled', {});
    });
    await waitFor(() => expect(screen.getAllByText('Final reply')).toHaveLength(1));
    expect(screen.queryByText('First words continue')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Next question' } });
    expect(screen.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
    expect(cancelled).toBe(true);
  } finally { if (!cancelled) controller.close(); fetchMock.mockRestore(); }
});

it('offers recovery without spinning or sending a second message after delivery fails', () => {
  const retry = vi.fn(), submit = vi.fn();
  render(<Conversation deliveryError={{ message: 'Unable to load. Please try again.', retryable: true }}
    onRetryDelivery={retry} submitAssistantQuery={submit} />);
  open();
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to load');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Another question' } });
  expect(screen.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry', exact: true }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Old reply')).toBeInTheDocument();
});

it('confirms before clearing and allows cancellation without a server request', () => {
  render(<Conversation />);
  open(); requestClear();
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByText('Old reply')).toBeInTheDocument();
});

it('clears on the server even while generating and resets history, draft and attachment', async () => {
  render(<Conversation pending getFrameImageData={vi.fn()} />);
  open();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Draft message' } });
  requestClear(); confirmClear();
  await waitFor(() => expect(screen.queryByText('Old reply')).not.toBeInTheDocument());
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/assistants/reset_session_messages'),
    { id: 'session-a' }, { headers: { Authorization: 'test-auth' } });
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByText('How can I help with your session?')).toBeInTheDocument();
});

it('retains history and shows a retryable error when clearing fails', async () => {
  axios.post.mockRejectedValueOnce({ response: { data: { error: 'Unable to clear' } } });
  render(<Conversation />);
  open(); requestClear(); confirmClear();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unable to clear'));
  expect(screen.getByText('Old reply')).toBeInTheDocument();
  confirmClear();
  await waitFor(() => expect(screen.queryByText('Old reply')).not.toBeInTheDocument());
});

it('does not apply an old clear response after navigating to another session', async () => {
  let resolve;
  axios.post.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const { rerender } = render(<Conversation />);
  open(); requestClear(); confirmClear();
  const nextHistory = [{ id: 'new', role: 'assistant', content: 'Second project reply' }];
  rerender(<Conversation id="session-b" initialMessages={nextHistory} />);
  expect(screen.queryByText('Old reply')).not.toBeInTheDocument();
  await act(async () => resolve(cleared));
  expect(screen.getByText('Second project reply')).toBeInTheDocument();
});

it('discards a frame capture completed after the conversation was cleared', async () => {
  let resolve;
  const submit = vi.fn();
  render(<Conversation submitAssistantQuery={submit} getFrameImageData={() => new Promise(done => { resolve = done; })} />);
  open();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Review frame' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Send', exact: true }));
  requestClear(); confirmClear();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await act(async () => resolve({ dataUrl: 'data:image/png;base64,frame' }));
  expect(submit).not.toHaveBeenCalled();
});

it('invalidates polling responses and timers on clear, navigation and unmount', () => {
  vi.useFakeTimers();
  let guard;
  function Guard({ id }) { guard = useAssistantRequestGuard(id); return null; }
  const { rerender, unmount } = render(<Guard id="a" />);
  const old = guard.capture();
  const poll = vi.fn();
  guard.setInterval(poll, 1000);
  guard.invalidate();
  vi.advanceTimersByTime(2000);
  expect(poll).not.toHaveBeenCalled();
  expect(guard.isCurrent(old)).toBe(false);
  guard.invalidate({ assistantSessionVersion: 1 });
  expect(guard.acceptSession({ sessionMessages: history })).toBe(false);
  expect(guard.acceptSession({ assistantSessionVersion: 1, sessionMessages: [] })).toBe(true);
  expect(guard.capture().serverVersion).toBe(1);
  const fresh = guard.capture();
  expect(guard.isCurrent(fresh)).toBe(true);
  rerender(<Guard id="b" />);
  expect(guard.isCurrent(fresh)).toBe(false);
  const navigated = guard.capture();
  unmount();
  expect(guard.isCurrent(navigated)).toBe(false);
});


it('renders retrieved public documentation citations safely without interpreting arbitrary markup', () => {
  render(<Conversation initialMessages={[{ id: 'cited', role: 'assistant', content: '[Audio reference](https://docs.samsar.one/audio) **Current guidance** [Unsafe](javascript:alert(1))' }]} />);
  open();
  expect(screen.getByRole('link', { name: 'Audio reference' })).toHaveAttribute('href', 'https://docs.samsar.one/audio');
  expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('Current guidance')).toBeInTheDocument();
});

it('preserves server line breaks, empty paragraphs and indentation around formatted text', () => {
  const content = '**Story idea**\n\nA fox enters the forest.\n  - Follow the lanterns.\n\n\n[Guide](https://docs.samsar.one/video)\n';
  render(<Conversation initialMessages={[{ id: 'formatted', role: 'assistant', content }]} />);
  open();
  const body = screen.getByText('Story idea').parentElement;
  expect(body.textContent).toBe('Story idea\n\nA fox enters the forest.\n  - Follow the lanterns.\n\n\nGuide\n');
  expect(within(body).getByRole('link', { name: 'Guide' })).toHaveAttribute('href', 'https://docs.samsar.one/video');
});


it('restores the saved model after a failed change and keeps the draft available for retry', async () => {
  let rejectSave;
  axios.post.mockReturnValueOnce(new Promise((_, reject) => { rejectSave = reject; }));
  const submit = vi.fn();
  render(<Conversation submitAssistantQuery={submit} />);
  open();
  const textbox = screen.getByRole('textbox');
  fireEvent.change(textbox, { target: { value: 'Draft question' } });
  const picker = screen.getByRole('combobox', { name: 'Assistant model', exact: true });
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: 'GPT 6.2 Astra XHigh' }));
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  fireEvent.keyDown(textbox, { key: 'Enter' });
  expect(submit).not.toHaveBeenCalled();
  await act(async () => rejectSave(new Error('offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to save the assistant model');
  expect(within(picker.closest('header')).getByText('Claude Fable 5.2')).toBeInTheDocument();
  expect(textbox).toHaveValue('Draft question');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
});

it('discards a late delete response after switching projects', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  let resolve;
  axios.post.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const { rerender } = render(<Conversation />);
  open();
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete this exchange' })[0]);
  const newHistory = [{ id: 'new', role: 'assistant', content: 'Second project reply' }];
  rerender(<Conversation id="session-b" initialMessages={newHistory} />);
  await act(async () => resolve({ data: { sessionDetails: { sessionMessages: history } } }));
  expect(screen.getByText('Second project reply')).toBeInTheDocument();
  expect(screen.queryByText('Old reply')).not.toBeInTheDocument();
});
