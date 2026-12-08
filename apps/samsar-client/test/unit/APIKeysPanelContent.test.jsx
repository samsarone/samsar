import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import APIKeysPanelContent from '../../src/components/account/APIKeysPanelContent.jsx';

const session = vi.hoisted(() => ({ user: { _id: 'owner' } }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({ useUser: () => session }));
vi.mock('../../src/contexts/ColorMode.jsx', () => ({ useColorMode: () => ({ colorMode: 'light' }) }));
vi.mock('../../src/utils/web.jsx', () => ({ getHeaders: () => ({ headers: { Authorization: 'Bearer fixture' } }) }));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('react-toastify', () => ({ ToastContainer: () => null, toast: { success: vi.fn(), error: vi.fn() } }));
const originalURL = globalThis.URL;
afterEach(() => { vi.restoreAllMocks(); vi.stubGlobal('URL', originalURL); });

it('downloads the issued key locally, dismisses it and shows only its server mask after remount', async () => {
  const secret = 'example-samsar-key-1234';
  const row = { _id: 'first', maskedKey: 'sk_live_••••••••1234', createdAt: new Date().toISOString() };
  axios.get.mockResolvedValueOnce({ data: { apiKeys: [] } }).mockResolvedValue({ data: { apiKeys: [row] } });
  axios.post.mockResolvedValue({ data: { secret, apiKey: row } });
  const download = vi.fn(() => 'blob:fixture');
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = download; static revokeObjectURL = revoke; });
  const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(this.download).toBe('samsar-api-key.txt');
    expect(this.href).toBe('blob:fixture');
  });
  const view = render(<APIKeysPanelContent />);
  await screen.findByText('No API keys found.');
  fireEvent.click(screen.getByRole('button', { name: 'Create Key' }));
  const panel = await screen.findByRole('region', { name: 'Your new API key' });
  expect(within(panel).getByText(secret)).toBeInTheDocument();
  expect(within(screen.getByRole('table')).queryByText(secret)).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Download key' }));
  expect(linkClick).toHaveBeenCalledOnce();
  const reader = new FileReader();
  const downloaded = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
  reader.readAsText(download.mock.calls[0][0]);
  expect(await downloaded).toBe(secret + '\n');
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:fixture'));
  fireEvent.click(within(panel).getByRole('button', { name: 'Done' }));
  expect(screen.queryByText(secret)).toBeNull();
  view.unmount();
  render(<APIKeysPanelContent />);
  await screen.findByText(row.maskedKey);
  expect(screen.queryByText(secret)).toBeNull();
  expect(screen.queryByRole('button', { name: /download|show/i })).toBeNull();
  expect(axios.post).toHaveBeenCalledTimes(1);
});
