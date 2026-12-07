import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import HelpPopover from '../../src/components/guidedHelp/HelpPopover.jsx';

it('only offers an unanchored credit hint when requested and keeps the page interactive', () => {
  const onBilling = vi.fn();
  const onDismiss = vi.fn();
  const props = {
    text: 'เติมเครดิตเพื่อสร้างวิดีโอต่อ',
    actionLabel: 'ไปที่หน้าการเรียกเก็บเงิน',
    dismissLabel: 'ซ่อนคำแนะนำ',
    onAction: onBilling,
    onDismiss,
  };
  const Page = ({ unanchored }) => <>
    <input aria-label="Prompt" />
    <HelpPopover {...props} unanchored={unanchored} />
  </>;
  const { rerender } = render(<Page unanchored={false} />);
  const input = screen.getByRole('textbox');
  input.focus();
  expect(screen.queryByText(props.text)).toBeNull();
  rerender(<Page unanchored />);
  expect(input).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent(props.text);
  fireEvent.click(screen.getByRole('button', { name: props.actionLabel }));
  expect(onBilling).toHaveBeenCalledOnce();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(onDismiss).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: props.dismissLabel }));
  expect(onDismiss).toHaveBeenCalledTimes(2);
  rerender(<Page unanchored={false} />);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

it('describes the control inside a section and removes only its own description', async () => {
  // jsdom has no layout engine. Supply a visible reference for the positioning middleware.
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(600);
  const anchor = document.createElement('div');
  const field = document.createElement('input');
  field.setAttribute('aria-describedby', 'field-description');
  anchor.appendChild(field);
  document.body.appendChild(anchor);
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 50, 200, 30));
  try {
    const { unmount } = render(<HelpPopover anchor={anchor} text="Choose the duration." dismissLabel="Hide tips" onDismiss={vi.fn()} />);
    const card = await screen.findByRole('complementary', { name: 'Choose the duration.' });
    const id = card.getAttribute('aria-labelledby');
    expect(field.getAttribute('aria-describedby').split(' ')).toEqual(['field-description', id]);
    field.setAttribute('aria-describedby', field.getAttribute('aria-describedby') + ' field-error');
    unmount();
    expect(field.getAttribute('aria-describedby')).toBe('field-description field-error');
  } finally {
    anchor.remove();
  }
});
