import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CreateAssistantWelcome, { useCreateAssistantWelcome } from '../../src/components/assistant/CreateAssistantWelcome.jsx';
import { useAssistantSuggestion } from '../../src/components/assistant/useAssistantSuggestion.js';

const idleMs = 5 * 60 * 1000;

function WelcomeHarness({ owner = 'guest', previewOpen = false }) {
  const { showWelcome, dismissWelcome } = useCreateAssistantWelcome(owner);
  return <>
    <form data-create-composer onSubmit={(event) => event.preventDefault()}>
      <textarea aria-label="Describe your video" />
      <select aria-label="Duration"><option>30</option><option>60</option></select>
      <button type="button">Focus mode</button>
      <button type="submit">Create video</button>
    </form>
    <button type="button" onClick={dismissWelcome}>Open assistant</button>
    <button type="button">Outside composer</button>
    {showWelcome && <button type="button" onClick={dismissWelcome}>Dismiss welcome</button>}
    {previewOpen && <div role="dialog" aria-modal="true"><video controls /></div>}
  </>;
}

const welcome = () => screen.queryByRole('button', { name: 'Dismiss welcome' });
const typePrompt = () => fireEvent.input(screen.getByRole('textbox'), { target: { value: 'A video idea' } });
function advance(ms) {
  act(() => { vi.advanceTimersByTime(ms); });
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => vi.restoreAllMocks());

it.each([
  ['typing the prompt', typePrompt],
  ['changing a setting', () => fireEvent.change(screen.getByRole('combobox'), { target: { value: '60' } })],
  ['clicking a composer control', () => fireEvent.click(screen.getByRole('button', { name: 'Focus mode' }))],
])('greets a first-time visitor after %s', (_case, interact) => {
  render(<WelcomeHarness />);
  fireEvent.click(screen.getByRole('button', { name: 'Outside composer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create video' }));
  advance(1000);
  expect(welcome()).toBeNull();
  interact();
  advance(799);
  expect(welcome()).toBeNull();
  advance(1);
  expect(welcome()).toBeVisible();
});

it('suppresses further welcomes after dismissal and scopes returning visits to the same user', () => {
  const first = render(<WelcomeHarness owner="account-a" />);
  typePrompt();
  advance(800);
  fireEvent.click(welcome());
  typePrompt();
  advance(idleMs + 1000);
  expect(welcome()).toBeNull();
  first.unmount();
  const returning = render(<WelcomeHarness owner="account-a" />);
  typePrompt();
  advance(idleMs - 1);
  expect(welcome()).toBeNull();
  advance(1);
  expect(welcome()).toBeVisible();
  returning.unmount();
  render(<WelcomeHarness owner="account-b" />);
  typePrompt();
  advance(800);
  expect(welcome()).toBeVisible();
});

it('treats manual opening as an introduction and cancels a queued welcome', () => {
  const first = render(<WelcomeHarness />);
  typePrompt();
  advance(300);
  fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
  advance(idleMs + 800);
  expect(welcome()).toBeNull();
  first.unmount();
  render(<WelcomeHarness />);
  typePrompt();
  advance(800);
  expect(welcome()).toBeNull();
});

it('requires five minutes without keyboard, pointer, input or scroll activity', () => {
  render(<WelcomeHarness />);
  const outside = screen.getByRole('button', { name: 'Outside composer' });
  for (const event of ['keydown', 'pointerdown', 'pointermove', 'input', 'scroll']) {
    advance(idleMs - 1);
    expect(welcome()).toBeNull();
    fireEvent(outside, new Event(event, { bubbles: true }));
  }
  advance(idleMs - 1);
  expect(welcome()).toBeNull();
  advance(1);
  expect(welcome()).toBeVisible();
});

it('restarts the idle countdown when a background tab becomes visible', () => {
  let hidden = false;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  render(<WelcomeHarness />);
  advance(idleMs - 1000);
  hidden = true;
  fireEvent(document, new Event('visibilitychange'));
  advance(idleMs * 2);
  expect(welcome()).toBeNull();
  hidden = false;
  fireEvent(document, new Event('visibilitychange'));
  advance(idleMs - 1);
  expect(welcome()).toBeNull();
  advance(1);
  expect(welcome()).toBeVisible();
});

it('defers a welcome while a published-video preview is open', () => {
  const view = render(<WelcomeHarness previewOpen />);
  advance(idleMs + 1);
  expect(welcome()).toBeNull();
  view.rerender(<WelcomeHarness />);
  fireEvent(document, new Event('pointermove', { bubbles: true }));
  advance(idleMs);
  expect(welcome()).toBeVisible();
});

it('cleans up scheduled greetings when leaving the Create workspace', () => {
  const view = render(<WelcomeHarness />);
  typePrompt();
  advance(300);
  view.rerender(<WelcomeHarness owner={null} />);
  typePrompt();
  advance(idleMs + 800);
  expect(welcome()).toBeNull();
});

it('offers guests a sign-in link that returns them to Create', () => {
  const dismiss = vi.fn();
  render(<CreateAssistantWelcome guest loginHref="/login?redirect=%2Fcreate" onDismiss={dismiss} />);
  expect(screen.getByRole('status')).toHaveTextContent('Tell me your video idea');
  const login = new URL(screen.getByRole('link', { name: 'Sign in to chat' }).href);
  expect(login.pathname).toBe('/login');
  expect(login.searchParams.get('redirect')).toBe('/create');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(dismiss).toHaveBeenCalledOnce();
});

it('offers a signed-in creator help with the current draft and opens chat on request', () => {
  const open = vi.fn();
  render(<CreateAssistantWelcome hasDraft guest={false} onOpen={open} />);
  expect(screen.getByRole('status')).toHaveTextContent('refine your prompt');
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
  expect(open).toHaveBeenCalledOnce();
});

function SuggestionHarness({ owner = 'example', create = false, replay = 0 }) {
  const { offer, markShown, dismiss } = useAssistantSuggestion(owner, { allowFirstUse: create, replay });
  return <>
    <div data-create-composer><input aria-label="Idea" /></div>
    <output>{offer}</output>
    <button onClick={markShown}>Show tip</button>
    <button onClick={dismiss}>Use assistant</button>
  </>;
}

it('keeps the idle timer running while another tip or editing defers the first-use introduction', () => {
  render(<SuggestionHarness create />);
  fireEvent.input(screen.getByLabelText('Idea'));
  advance(800);
  expect(screen.getByRole('status')).toHaveTextContent('first-use');
  fireEvent.keyDown(screen.getByLabelText('Idea'), { key: 'A' });
  advance(idleMs - 1);
  expect(screen.getByRole('status')).toHaveTextContent('first-use');
  advance(1);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
});

it.each(['Show tip', 'Use assistant'])('caps the idle suggestion for this account and tab after %s', action => {
  const view = render(<SuggestionHarness />);
  fireEvent.input(screen.getByLabelText('Idea'));
  advance(800);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  advance(idleMs);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
  fireEvent.click(screen.getByRole('button', { name: action }));
  view.unmount();
  const returning = render(<SuggestionHarness create />);
  fireEvent.input(screen.getByLabelText('Idea'));
  advance(idleMs + 1000);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  returning.rerender(<SuggestionHarness replay={1} />);
  advance(idleMs);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
  returning.rerender(<SuggestionHarness owner="second-account" />);
  advance(idleMs);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
});

it('keeps one timer for repeated pointer movement and starts a new countdown for a deferred idle offer', () => {
  const timer = vi.spyOn(globalThis, 'setTimeout');
  render(<SuggestionHarness />);
  const before = timer.mock.calls.length;
  const outside = screen.getByRole('button', { name: 'Show tip' });
  for (let i = 0; i < 50; i++) fireEvent.pointerMove(outside);
  expect(timer.mock.calls).toHaveLength(before);
  advance(idleMs);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
  fireEvent.pointerMove(outside);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  advance(idleMs);
  expect(screen.getByRole('status')).toHaveTextContent('idle');
});

it('keeps a displayed offer reachable and tucks it away when editing resumes', () => {
  render(<SuggestionHarness />);
  advance(idleMs);
  fireEvent.click(screen.getByRole('button', { name: 'Show tip' }));
  fireEvent.pointerMove(screen.getByLabelText('Idea'));
  fireEvent.keyDown(screen.getByLabelText('Idea'), { key: 'Tab' });
  expect(screen.getByRole('status')).toHaveTextContent('idle');
  fireEvent.input(screen.getByLabelText('Idea'));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  advance(idleMs);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
