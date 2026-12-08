import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';

const scenario = vi.hoisted(() => ({ user: {}, headers: {}, deployment: {}, inference: {}, standalone: false }));
vi.mock('axios', () => ({ default: { put: vi.fn(), post: vi.fn(), get: vi.fn() } }));
vi.mock('../../src/contexts/UserContext.jsx', () => ({ useUser: () => scenario.user }));
vi.mock('../../src/utils/web.jsx', () => ({ getHeaders: () => scenario.headers }));
vi.mock('../../src/hooks/useDeploymentModelAvailability.js', () => ({ useDeploymentModelAvailability: () => scenario.deployment }));
vi.mock('../../src/hooks/useInferenceModelAvailability.js', () => ({ useInferenceModelAvailability: () => scenario.inference }));
vi.mock('../../src/components/common/OverflowContainer.tsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../src/utils/environment.jsx', () => ({ get IS_STANDALONE_DEPLOYMENT() { return scenario.standalone; } }));
vi.mock('../../src/components/landing/CreatePublishedGallery.jsx', () => ({
  default: (props) => <section aria-label="Published videos">{JSON.stringify(props)}</section>,
}));
vi.mock('../../src/components/oneshot_editor/OneshotEditorContainer.jsx', () => ({ preloadOneshotEditor: vi.fn().mockResolvedValue(undefined) }));
import { GuidedHelpProvider } from '../../src/components/guidedHelp/GuidedHelpContext.jsx';
import CreateLanding from '../../src/components/landing/CreateLanding.jsx';

function CurrentRoute() {
  const location = useLocation();
  return <output aria-label="Current route">{location.pathname}{location.search}</output>;
}
function mount() {
  return render(<MemoryRouter initialEntries={['/create']}><CreateLanding /><CurrentRoute /></MemoryRouter>);
}
function enterPrompt(prompt = 'A quiet city waking up') {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: prompt } });
}
function submit() { fireEvent.submit(screen.getByRole('button', { name: 'Create video' }).closest('form')); }

beforeEach(() => {
  scenario.user = { user: { _id: 'user' }, userInitiated: true, userFetching: false };
  scenario.headers = { headers: { Authorization: 'Bearer test' } };
  scenario.deployment = { isStandaloneDeployment: false, isLoading: false };
  scenario.inference = { isLoading: false, inferenceModelOptions: [
    { value: 'claude-fable-5.2', label: 'Claude Fable 5.2' }, { value: 'gpt-6.2-astra', label: 'GPT 6.2 Astra' },
  ] };
  scenario.standalone = false;
  axios.get.mockReset();
  axios.put.mockReset().mockImplementation(async (_url, body) => ({ data: body }));
  axios.post.mockReset().mockResolvedValue({ data: { session_id: 'new-video', request_id: 'new-video' } });
});

describe('simple create landing', () => {
  it('resumes the current draft chat and opens a separate chat after clearing or submitting the draft', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }));
    const openedDrafts = [];
    axios.post.mockImplementation(async (url, payload) => {
      if (url.endsWith('/assistants/workspace')) {
        expect(payload.workspace).toBe('create');
        expect(payload.draftId).toMatch(/^[a-f0-9]{24}$/);
        openedDrafts.push(payload.draftId);
        return { data: { id: payload.draftId, draftId: payload.draftId } };
      }
      return { data: { session_id: 'new-video' } };
    });
    axios.get.mockImplementation(async url => {
      const first = url.includes(openedDrafts[0]);
      return { data: { sessionDetails: { sessionMessageGenerationPending: false,
        sessionMessages: first ? [{ id: 'first', role: 'assistant', content: 'Original draft reply' }] : [] } } };
    });
    const toggle = async () => fireEvent.click(await screen.findByRole('button', { name: 'Assistant', exact: true }));
    const first = mount();
    enterPrompt('First idea');
    await toggle();
    await screen.findByText('Original draft reply');
    first.unmount();
    const resumed = mount();
    await toggle();
    await screen.findByText('Original draft reply');
    expect(openedDrafts[1]).toBe(openedDrafts[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Clear', exact: true }));
    await toggle();
    await waitFor(() => expect(openedDrafts).toHaveLength(3));
    expect(openedDrafts[2]).not.toBe(openedDrafts[0]);
    expect(screen.queryByText('Original draft reply')).not.toBeInTheDocument();
    await toggle();
    enterPrompt('Second idea');
    submit();
    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/vidgenie/new-video'));
    resumed.unmount();
    mount();
    await toggle();
    await waitFor(() => expect(openedDrafts).toHaveLength(4));
    expect(new Set(openedDrafts).size).toBe(3);
  });

  it('applies model and format edits to this render and discards cancelled edits', async () => {
    axios.post.mockResolvedValueOnce({ data: { session_id: 'new-video' } });
    mount();
    enterPrompt();
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Video options' }));
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Text model' }), { target: { value: 'gpt-6.2-astra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    open();
    expect(screen.getByRole('combobox', { name: 'Text model' })).toHaveValue('claude-fable-5.2');
    fireEvent.change(screen.getByRole('combobox', { name: 'Text model' }), { target: { value: 'gpt-6.2-astra' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Reasoning effort' }), { target: { value: 'xhigh' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Image model' }), { target: { value: 'SEEDREAM' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Video model' }), { target: { value: 'VEO3.1I2V' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Portrait 9:16' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('9:16');
    submit();
    await waitFor(() => expect(axios.post).toHaveBeenCalled());
    expect(axios.post.mock.calls[0][1].input).toMatchObject({ inference_model: 'gpt-6.2-astra', effort: 'xhigh',
      image_model: 'SEEDREAM', video_model: 'VEO3.1I2V', aspect_ratio: '9:16' });
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('lets guests restore hidden tips in Video options without submitting their draft', async () => {
    scenario.user.user = null;
    const key = 'samsar.guidedHelp.v1:guest';
    localStorage.setItem(key, JSON.stringify({ enabled: false, seen: ['create-options'] }));
    render(<MemoryRouter initialEntries={['/create']}>
      <GuidedHelpProvider><CreateLanding /><CurrentRoute /></GuidedHelpProvider>
    </MemoryRouter>);

    enterPrompt('An unfinished idea');
    fireEvent.click(screen.getByRole('button', { name: 'Video options' }));
    const checkbox = await screen.findByRole('checkbox', { name: 'Show page tips' });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(JSON.parse(localStorage.getItem(key))).toMatchObject({ enabled: true, seen: ['create-options'] });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox')).toHaveValue('An unfinished idea');
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/create');
    expect(axios.post).not.toHaveBeenCalled();
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('shows a prompt, visible render estimate and duration controls without creating a session', () => {
    mount();
    expect(screen.getByRole('heading', { name: 'Create video' })).toBeVisible();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('60');
    expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('16:9');
    expect(screen.getByRole('status', { name: 'Render estimate' })).toHaveTextContent('2,160 credits');
    expect(screen.getByRole('button', { name: 'Video options' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Claude Fable 5.2' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveAttribute('maxlength', '4000');
    expect(screen.getByRole('button', { name: 'Create video' })).toBeDisabled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('shows platform publications only in the production edition', async () => {
    const view = mount();
    expect(await screen.findByRole('region', { name: 'Published videos' })).toBeInTheDocument();
    view.unmount();
    scenario.standalone = true;
    mount();
    expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
  });

  it('creates a fresh automatic video with the new defaults and opens its progress view', async () => {
    mount();
    enterPrompt('  A quiet city waking up  ');
    submit();
    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/vidgenie/new-video?view=preview'));
    expect(axios.post).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/v2/video/step/text_to_video'), { input: {
      prompt: 'A quiet city waking up', inference_model: 'claude-fable-5.2', image_model: 'GPTIMAGE2.5',
      video_model: 'HAPPYWANI2V', duration: 60, aspect_ratio: '16:9', language: 'auto',
      enable_subtitles: false, generation_step_mode: 'one_step', auto_render_full_video: true,
      manual_step_stages: [], effort: 'high',
    } }, scenario.headers);
    expect(localStorage.getItem('videoSessionId')).toBe('new-video');
    expect(sessionStorage.getItem('samsarCreatePrompt')).toBeNull();
  });

  it('submits partner renders with their scoped account and opens that request’s status', async () => {
    scenario.user.user = { _id: 'partner', isExternalUser: true, generationCredits: 10000 };
    axios.post.mockResolvedValueOnce({ data: { request_id: 'partner/request', session_id: 'internal' } });
    localStorage.setItem('samsarExternalCreationDefaults:partner', JSON.stringify({ enableSubtitles: true, subtitleLanguage: 'th' }));
    localStorage.setItem('videoSessionId', 'previous');
    mount();
    expect(screen.getByRole('link', { name: 'External Studio' })).toHaveAttribute('href', '/external/studio');
    expect(screen.getByRole('link', { name: 'Change defaults' })).toHaveAttribute('href', '/external/studio#settings');
    enterPrompt();
    submit();
    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/external/studio?request=partner%2Frequest'));
    expect(axios.post).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/v1/external_users/text_to_video'), {
      input: expect.objectContaining({ prompt: 'A quiet city waking up', duration: 60, language: 'auto', enable_subtitles: true, subtitle_language: 'th' }),
    }, scenario.headers);
    expect(axios.post.mock.calls[0][1].input).not.toHaveProperty('generation_step_mode');
    expect(axios.put).not.toHaveBeenCalled();
    expect(localStorage.getItem('videoSessionId')).toBe('previous');
  });

  it('omits the saved subtitle language when subtitles are off in Settings', async () => {
    scenario.user.user.createDefaults = { enableSubtitles: false, subtitleLanguage: 'th' };
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Video options' }));
    await screen.findByRole('dialog', { name: 'Video options' });
    expect(screen.queryByRole('checkbox', { name: 'Enable subtitles' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Subtitle language' })).toBeNull();
    enterPrompt(); submit();
    await waitFor(() => expect(axios.post).toHaveBeenCalledOnce());
    expect(axios.post.mock.calls[0][1].input.enable_subtitles).toBe(false);
    expect(axios.post.mock.calls[0][1].input).not.toHaveProperty('subtitle_language');
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('renders without subtitles when a standalone deployment lacks a subtitle provider', async () => {
    scenario.user.user.createDefaults = { enableSubtitles: true };
    scenario.deployment = {
      isStandaloneDeployment: true, hasSubtitleGenerationCredentials: false,
      textToVideoImageModelValues: ['GPTIMAGE2.5'], textToVideoVideoModelValues: ['HAPPYWANI2V'],
    };
    scenario.inference.modelValues = ['claude-fable-5.2'];
    mount();
    enterPrompt(); submit();
    await waitFor(() => expect(axios.post).toHaveBeenCalledOnce());
    expect(axios.post.mock.calls[0][1].input.enable_subtitles).toBe(false);
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('links partner accounts with insufficient credits to their own recharge form', () => {
    scenario.user.user = { _id: 'partner', isExternalUser: true, generationCredits: 0 };
    mount();
    const billing = screen.getByRole('link', { name: 'Purchase credits' });
    expect(billing).toHaveAttribute('href', '/external/studio#credits');
    expect(billing).toHaveAttribute('data-help-credit-blocked', 'true');
    enterPrompt();
    expect(screen.getByRole('button', { name: 'Create video' })).toBeDisabled();
  });

  it('honors model and language preferences saved in account settings', async () => {
    scenario.user.user = { _id: 'user', selectedInferenceModel: 'gpt-6.1-sol', selectedInferenceEffort: 'xhigh', agentImageModel: 'SEEDREAM', agentVideoModel: 'VEO3.1I2V', preferredLanguage: 'ja' };
    mount();
    const gallery = await screen.findByRole('region', { name: 'Published videos' });
    expect(JSON.parse(gallery.textContent)).toEqual({ videoModel: 'VEO3.1I2V' });
    enterPrompt(); submit();
    await waitFor(() => expect(axios.post).toHaveBeenCalled());
    expect(axios.post.mock.calls[0][1].input).toMatchObject({ inference_model: 'gpt-6.1-sol', effort: 'xhigh', image_model: 'SEEDREAM', video_model: 'VEO3.1I2V', language: 'ja' });
  });

  it('retains the draft through sign-in and restores it when returning', () => {
    scenario.user.user = null;
    const view = mount(); enterPrompt(); submit();
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/login?redirect=%2Fcreate');
    expect(axios.post).not.toHaveBeenCalled();
    view.unmount(); mount();
    expect(screen.getByRole('textbox')).toHaveValue('A quiet city waking up');
  });

  it('restores guest choices on reload and uses the signed-in account’s preferences after login', () => {
    scenario.user.user = null;
    const first = mount();
    fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '30' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Aspect ratio' }), { target: { value: '9:16' } });
    first.unmount();
    const view = mount();
    expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('30');
    expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('9:16');
    scenario.user.user = { _id: 'returning', createDefaults: { duration: 120, aspectRatio: '1:1' } };
    view.rerender(<MemoryRouter><CreateLanding /><CurrentRoute /></MemoryRouter>);
    expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('120');
    expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('1:1');
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('keeps signed-in quick edits on the current render and starts the next draft from Settings', async () => {
    scenario.user.user.createDefaults = { duration: 30, aspectRatio: '9:16', enableSubtitles: true, subtitleLanguage: 'ja' };
    const view = mount();
    fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '90' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Aspect ratio' }), { target: { value: '16:9' } });
    enterPrompt(); submit();
    await waitFor(() => expect(axios.post).toHaveBeenCalledOnce());
    expect(axios.post.mock.calls[0][1].input).toMatchObject({ duration: 90, aspect_ratio: '16:9', enable_subtitles: true, subtitle_language: 'ja' });
    view.unmount();
    mount();
    expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('30');
    expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('9:16');
    expect(axios.put).not.toHaveBeenCalled();
  });

  it('links a rejected render to billing using the server quote and keeps the draft for an affordable retry', async () => {
    scenario.user.user.generationCredits = 3000;
    axios.post.mockRejectedValueOnce({ response: { status: 402, data: { message: 'Insufficient credits.', requiredCredits: 2160, availableCredits: 1100 } } });
    mount(); enterPrompt(); submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('This render needs 2,160 credits. Your balance is 1,100.');
    expect(screen.getByRole('link', { name: 'Purchase credits' })).toHaveAttribute('href', '/account/billing');
    expect(screen.getByRole('textbox')).toHaveValue('A quiet city waking up');
    fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '90' } });
    expect(screen.getByRole('alert')).toHaveTextContent('This render needs 3,240 credits. Your balance is 1,100.');
    fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '30' } });
    expect(screen.queryByRole('link', { name: 'Purchase credits' })).toBeNull();
    expect(document.querySelector('[data-help-credit-blocked]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create video' })).toBeEnabled();
    submit();
    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/vidgenie/new-video'));
  });

  it('prevents duplicate submissions while a request is pending', async () => {
    let resolve;
    axios.post.mockReturnValue(new Promise(done => { resolve = done; }));
    mount();
    await screen.findByRole('region', { name: 'Published videos' });
    enterPrompt();
    const form = screen.getByRole('button', { name: 'Create video' }).closest('form');
    fireEvent.submit(form); fireEvent.submit(form);
    expect(axios.post).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Creating your video...' })).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
    await act(async () => resolve({ data: { session_id: 'new-video' } }));
    // The outgoing composer can remain mounted while the preview route loads.
    expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
  });

  it('keeps the draft when the server does not return a session', async () => {
    axios.post.mockResolvedValueOnce({ data: {} });
    mount(); enterPrompt(); submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to create your video.');
    expect(sessionStorage.getItem('samsarCreatePrompt')).toBe('A quiet city waking up');
  });

  it('uses configured model availability without silently changing user choices', async () => {
    scenario.deployment = { isStandaloneDeployment: true, isLoading: false, textToVideoImageModelValues: ['GPTIMAGE2.5'], textToVideoVideoModelValues: ['VEO3.1I2VFAST'] };
    scenario.inference = { isLoading: false, modelValues: ['claude-opus-5.5'] };
    mount(); enterPrompt(); submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Your default models are unavailable.');
    expect(axios.post).not.toHaveBeenCalled();
  });
});


it('uses persisted Create defaults and forwards a duration override with the chosen models', async () => {
  scenario.user.user = { _id: 'user', selectedInferenceModel: 'claude-opus-5.5', createDefaults: {
    inferenceModel: 'gpt-6.2-astra', inferenceEffort: 'xhigh', imageModel: 'SEEDREAM',
    videoModel: 'SEEDANCE2.5I2V', duration: 60, aspectRatio: '9:16', enableSubtitles: true,
  } };
  mount();
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('60');
  expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('9:16');
  expect(screen.getByRole('status', { name: 'Render estimate' })).toHaveTextContent('3,600 credits');
  fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '90' } });
  expect(screen.getByRole('status', { name: 'Render estimate' })).toHaveTextContent('5,400 credits');
  enterPrompt(); submit();
  await waitFor(() => expect(axios.post).toHaveBeenCalled());
  expect(axios.post.mock.calls[0][1].input).toMatchObject({ inference_model: 'gpt-6.2-astra', effort: 'xhigh', image_model: 'SEEDREAM', video_model: 'SEEDANCE2.5I2V', duration: 90, aspect_ratio: '9:16', enable_subtitles: true });
  expect(axios.put).not.toHaveBeenCalled();
});

it('shows provider billing instead of an invented credit estimate in standalone deployments', () => {
  scenario.deployment = { isStandaloneDeployment: true, isLoading: false };
  scenario.user.user.generationCredits = 0;
  mount();
  expect(screen.getByRole('status', { name: 'Render estimate' })).toHaveTextContent('API charge');
  expect(screen.queryByRole('link', { name: 'Purchase credits' })).toBeNull();
});

it('shows a purchase link only when the selected duration and model cost more than the hosted balance', async () => {
  scenario.user.user = { _id: 'user', generationCredits: 1800, createDefaults: { videoModel: 'SEEDANCE2.5I2V', duration: 60 } };
  mount();
  enterPrompt();
  expect(screen.getByRole('alert')).toHaveTextContent('This render needs 3,600 credits. Your balance is 1,800.');
  expect(screen.getByRole('link', { name: 'Purchase credits' })).toHaveAttribute('href', '/account/billing');
  expect(screen.getByRole('button', { name: 'Create video' })).toBeDisabled();
  submit();
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '30' } });
  expect(screen.queryByRole('link', { name: 'Purchase credits' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Create video' })).toBeEnabled();
  submit();
  await waitFor(() => expect(axios.post).toHaveBeenCalledOnce());
});

it('hydrates saved defaults with the profile and resets overrides when the account changes', () => {
  const view = mount();
  scenario.user.user = { _id: 'user', createDefaults: { duration: 60, aspectRatio: '9:16' } };
  view.rerender(<MemoryRouter><CreateLanding /><CurrentRoute /></MemoryRouter>);
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('60');
  fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '90' } });
  scenario.user.user = { _id: 'other', createDefaults: { duration: 10 } };
  view.rerender(<MemoryRouter><CreateLanding /><CurrentRoute /></MemoryRouter>);
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('10');
});

it('hides inspiration in focus mode and restores it with Escape', async () => {
  mount();
  expect(await screen.findByRole('region', { name: 'Published videos' })).toBeVisible();
  enterPrompt();
  fireEvent.click(screen.getByRole('button', { name: 'Focus mode' }));
  expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('A quiet city waking up');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(await screen.findByRole('region', { name: 'Published videos' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(sessionStorage.getItem('samsarCreatePrompt')).toBe('');
});

it('blocks aspect ratios unsupported by the selected models before starting a render', async () => {
  scenario.user.user = { _id: 'user', createDefaults: { videoModel: 'VEO3.1I2VFAST', aspectRatio: '1:1' } };
  mount();
  expect(screen.getByRole('option', { name: 'Square · 1:1' })).toBeDisabled();
  enterPrompt(); submit();
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an aspect ratio supported by both the image and video model.');
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Aspect ratio' }), { target: { value: '9:16' } });
  submit();
  await waitFor(() => expect(axios.post).toHaveBeenCalledOnce());
  expect(axios.post.mock.calls[0][1].input.aspect_ratio).toBe('9:16');
});

it('omits hosted inspiration when deployment availability reports standalone', () => {
  scenario.deployment = { isStandaloneDeployment: true, isLoading: false };
  mount();
  expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Describe your video' })).toBeVisible();
});

it('explains saved defaults and links to account defaults without changing render overrides', async () => {
  scenario.user.user = { _id: 'user', createDefaults: { duration: 60, aspectRatio: '9:16', enableSubtitles: true } };
  const { container } = mount();
  const header = screen.getByRole('heading', { name: 'Create video' }).closest('header');
  expect(header).toHaveClass('video-composer-header');
  expect(header.querySelector('img, picture')).toBeNull();
  expect(container.querySelector('main')).toHaveClass('vidgenie-editor-shell');
  expect(screen.getByRole('link', { name: 'Change defaults' })).toHaveAttribute('href', '/account/settings/defaults');
  fireEvent.change(screen.getByRole('combobox', { name: 'Duration' }), { target: { value: '90' } });
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveAttribute('title', 'Default duration: 60 seconds.');
  expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveAttribute('title', 'Default aspect ratio: 9:16.');
  expect(screen.queryByRole('link', { name: 'Claude Fable 5.2' })).toBeNull();
  expect(screen.queryByRole('dialog', { name: 'Video options' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Video options' }));
  const guidance = await screen.findByRole('dialog', { name: 'Video options' });
  expect(guidance).toHaveTextContent('Claude Fable 5.2');
  expect(guidance).toHaveTextContent('Saved defaults: 60s · 9:16');
  expect(screen.queryByRole('checkbox', { name: 'Enable subtitles' })).toBeNull();
  expect(guidance).toHaveTextContent('Quick changes apply to this video.');
  fireEvent.keyDown(guidance, { key: 'Escape' });
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('90');
  fireEvent.click(screen.getByRole('link', { name: 'Change defaults' }));
  expect(screen.getByLabelText('Current route')).toHaveTextContent('/account/settings/defaults');
  expect(axios.post).not.toHaveBeenCalled();
});

it.each(['profile', 'models'])('shows a composer skeleton until %s defaults resolve without losing the draft', async (loading) => {
  sessionStorage.setItem('samsarCreatePrompt', 'A saved idea');
  if (loading === 'profile') scenario.user = { user: null, userInitiated: false, userFetching: true };
  else scenario.deployment.isLoading = true;
  const view = mount();
  const status = screen.getByRole('status', { name: 'Loading...' });
  expect(status).toHaveAttribute('aria-busy', 'true');
  expect(status.querySelectorAll('button, input, select, textarea, a')).toHaveLength(0);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('status', { name: 'Render estimate' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Published videos' })).toBeNull();
  scenario.user = { user: { _id: 'user', createDefaults: { duration: 60, aspectRatio: '9:16' } }, userInitiated: true, userFetching: false };
  scenario.deployment.isLoading = false;
  view.rerender(<MemoryRouter><CreateLanding /><CurrentRoute /></MemoryRouter>);
  expect(screen.queryByRole('status', { name: 'Loading...' })).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('A saved idea');
  expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveValue('60');
  expect(screen.getByRole('combobox', { name: 'Aspect ratio' })).toHaveValue('9:16');
  expect(axios.post).not.toHaveBeenCalled();
});
