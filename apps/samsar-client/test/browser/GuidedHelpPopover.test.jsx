import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import HelpPopover from '../../src/components/guidedHelp/HelpPopover.jsx';
import '../../src/index.css';

const copy = { text: 'Choose a model for your video.', dismissLabel: 'Hide tips', actionLabel: 'Next' };

function AnchoredExample({ onAction, onDismiss, scroller }) {
  const [anchor, setAnchor] = useState(null);
  const [show, setShow] = useState(true);
  const target = <button ref={setAnchor} type="button" aria-describedby="existing-description">Model</button>;
  return <>
    <p id="existing-description">Model selection</p>
    {scroller
      ? <div data-testid="scroller" style={{ position: 'fixed', top: 260, height: 60, overflow: 'auto' }}>
        {target}<div style={{ height: 400 }} />
      </div>
      : <div style={{ position: 'fixed', right: 0, bottom: 0 }}>{target}</div>}
    {show && <HelpPopover {...copy} anchor={anchor} onAction={onAction} onDismiss={() => { onDismiss(); setShow(false); }} />}
  </>;
}

it('places help above a narrow viewport edge and dismisses without disturbing the underlying control', async () => {
  await page.viewport(320, 540);
  const onAction = vi.fn();
  const onDismiss = vi.fn();
  render(<AnchoredExample onAction={onAction} onDismiss={onDismiss} />);
  const target = screen.getByRole('button', { name: 'Model' });
  target.focus();
  const card = await screen.findByRole('complementary', { name: copy.text });
  const rect = card.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(11);
  expect(rect.right).toBeLessThanOrEqual(309);
  expect(rect.bottom).toBeLessThan(target.getBoundingClientRect().top);
  expect(card.dataset.side).toBe('top');
  expect(target).toHaveFocus();
  expect(target).toHaveAccessibleDescription('Model selection ' + copy.text);
  await userEvent.click(screen.getByRole('button', { name: copy.actionLabel }));
  expect(onAction).toHaveBeenCalledOnce();
  await userEvent.keyboard('{Escape}');
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(target).toHaveFocus();
  expect(target).toHaveAccessibleDescription('Model selection');
});

it('hides and restores the tip when the anchor scrolls through a clipped editor pane', async () => {
  await page.viewport(1024, 700);
  render(<AnchoredExample scroller onDismiss={vi.fn()} onAction={vi.fn()} />);
  const card = await screen.findByRole('complementary', { name: copy.text });
  const pane = screen.getByTestId('scroller');
  pane.scrollTop = 200;
  await waitFor(() => expect(card).not.toBeVisible());
  pane.scrollTop = 0;
  await waitFor(() => expect(card).toBeVisible());
});

it('only surfaces an unanchored hint when explicitly requested', async () => {
  await page.viewport(320, 540);
  const props = { ...copy, anchor: null, onDismiss: vi.fn(), onAction: vi.fn() };
  const { rerender } = render(<HelpPopover {...props} />);
  expect(screen.queryByRole('complementary')).toBeNull();
  rerender(<HelpPopover {...props} unanchored />);
  const card = screen.getByRole('complementary', { name: copy.text });
  expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(529);
  expect(card.getBoundingClientRect().left).toBeGreaterThanOrEqual(11);
  await userEvent.click(screen.getByRole('button', { name: copy.dismissLabel }));
  expect(props.onDismiss).toHaveBeenCalledOnce();
});
