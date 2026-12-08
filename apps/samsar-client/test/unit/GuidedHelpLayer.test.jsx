import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import GuidedHelpLayer from '../../src/components/guidedHelp/GuidedHelpLayer.jsx';
import { labels, stepsFor } from '../../src/components/guidedHelp/guides.js';
import { otherGuides } from '../../src/components/guidedHelp/other.js';
import { createSteps } from '../../src/components/guidedHelp/create.js';

vi.mock('../../src/components/guidedHelp/HelpPopover.jsx', () => ({
  default: ({ text, onVisible, anchor, actionLabel, onAction, dismissLabel, onDismiss }) => {
    useEffect(() => { onVisible?.(); }, [onVisible]);
    return <aside data-guided-help-popover="" data-anchor={anchor?.dataset.helpTarget}>
      <p>{text}</p><button onClick={onAction}>{actionLabel}</button>
      <button onClick={onDismiss}>{dismissLabel}</button>
    </aside>;
  },
}));

const user = { _id: 'owner', generationCredits: 1000 };
function Fixture({ content, external, launched }) {
  const location = useLocation();
  const [seen, setSeen] = useState([]);
  const [enabled, setEnabled] = useState(true);
  function markSeen(id) {
    setSeen(previous => previous.includes(id) ? previous : [...previous, id]);
  }
  return <>
    {content}
    <button data-help-target="assistant-launcher" onClick={launched}>Chat</button>
    {enabled && <GuidedHelpLayer key={location.key} pathname={location.pathname}
      user={external ? { ...user, isExternalUser: true } : user} replay={0} seen={seen}
      markSeen={markSeen} hide={() => setEnabled(false)} />}
    <output>{location.pathname + location.hash}</output>
  </>;
}
function mount(props, pathname = '/create') {
  const view = next => <MemoryRouter initialEntries={[pathname]}><Fixture {...next} /></MemoryRouter>;
  const result = render(view(props));
  return next => result.rerender(view(next));
}
const card = () => document.querySelector('[data-guided-help-popover]');
async function tick(ms = 50) {
  // Deliver DOM mutation observations before the next animation frame.
  await act(async () => { await Promise.resolve(); await vi.advanceTimersByTimeAsync(ms); });
}
beforeEach(() => {
  vi.useFakeTimers();
  const rect = new DOMRect(30, 50, 160, 40);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([rect]);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
});

it('follows available controls, pauses for focused text and dialogs, and resumes without repeating completed tips', async () => {
  const content = (hidden, modal, busy = false) => <>
    <textarea data-help-target="create-prompt" aria-label="Prompt" />
    <section aria-busy={busy}><button hidden={hidden} data-help-target="create-format">Format</button></section>
    {modal && <div role="dialog">Dialog</div>}
  </>;
  const update = mount({ content: content(true, false) });
  await tick(801);
  expect(card()).toHaveTextContent(createSteps[0].en);
  act(() => screen.getByRole('textbox').focus());
  await tick();
  expect(card()).toBeNull();
  fireEvent.input(screen.getByRole('textbox'), { target: { value: 'My draft' } });
  act(() => screen.getByRole('textbox').blur());
  update({ content: content(false, false, true) });
  await tick();
  expect(card()).toBeNull();
  update({ content: content(false, true) });
  await tick();
  expect(card()).toBeNull();
  update({ content: content(false, false) });
  await tick();
  expect(card()).toHaveTextContent(createSteps[1].en);
  fireEvent.click(screen.getByRole('button', { name: labels.en.done }));
  expect(card()).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('My draft');
});

it.each([[false, '/account/billing'], [true, '/external/studio#credits']])(
  'gives an actual render block priority and opens the correct wallet (external=%s)', async (external, destination) => {
    const update = mount({ external, content: <button data-help-target="create-options">Options</button> });
    await tick(801);
    expect(card()).toHaveTextContent(createSteps[2].en);
    update({ external, content: <><span data-help-credit-blocked="true">Shortfall</span>
      <button data-help-target="create-options">Options</button></> });
    await tick();
    expect(card()).toHaveTextContent(labels.en.credits);
    expect(document.querySelectorAll('[data-guided-help-popover]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: labels.en.billing }));
    expect(screen.getByText(destination)).toBeVisible();
  }
);

it('offers the assistant after five idle minutes, only opens it on request, and caps the suggestion across visits', async () => {
  const launched = vi.fn();
  const update = mount({ launched });
  await tick(4 * 60 * 1000);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Chat' }));
  await tick(5 * 60 * 1000 - 1);
  expect(card()).toBeNull();
  await tick(1);
  expect(card()).toHaveTextContent(labels.en.ideas);
  expect(launched).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: labels.en.assistant }));
  expect(launched).toHaveBeenCalledOnce();
  expect(card()).toBeNull();
  update({ launched, content: <button data-help-target="create-options">Options</button> });
  await tick();
  fireEvent.click(screen.getByRole('button', { name: labels.en.hide }));
  await tick(5 * 60 * 1000);
  expect(card()).toBeNull();
});

it.each(['/login', '/Register/', '/forgot_password', '/reset_password', '/extension-auth',
  '/verify', '/verify_email', '/account/usage', '/account/images', '/account/sounds',
  '/account/scenes', '/account/videos'])('leaves %s without a page tour', (path) => {
  expect(stepsFor(path, user)).toEqual([]);
});

it('keeps sign-in quiet even when an assistant launcher is visible through the idle timeout', async () => {
  mount({ content: <button data-help-target="login-google">Sign in with Google</button> }, '/login');
  await tick(801);
  expect(card()).toBeNull();
  await tick(5 * 60 * 1000);
  expect(card()).toBeNull();
});

it('routes aliases and read-only links to applicable localized hints', () => {
  for (const path of ['/vidgenie/1', '/vidgpt/1', '/videogpt/1', '/vidgemie/1', '/quick_video/1']) {
    expect(stepsFor(path, user).map(s => s.target)).toContain('vidgenie-duration');
  }
  expect(stepsFor('/iamge/studio/1', user)).toEqual(stepsFor('/image/studio/1', user));
  expect(stepsFor('/video/share/token', user).map(s => s.target)).toEqual(['studio-shared-access']);
  expect(stepsFor('/video/collab/token', null).map(s => s.target)).toEqual(['studio-shared-access']);
  const editorPaths = ['/create', '/video/one', '/quick_video', '/image/studio/one', '/audio/studio'];
  const catalog = [...editorPaths.flatMap(path => stepsFor(path, user)), ...otherGuides.flatMap(guide => guide.steps)];
  for (const step of catalog) {
    expect(step.en).toBeTruthy();
    expect(step.th).toMatch(/[ก-๙]/);
    expect(step.ja).toMatch(/[ぁ-んァ-ヶ一-龯]/);
  }
});
