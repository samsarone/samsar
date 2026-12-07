import { useEffect, useState } from 'react';
import axios from 'axios';
import AssistantHome from './AssistantHome.jsx';
import { getHeaders } from '../../utils/web.jsx';
import { useAssistantRequestGuard } from '../../hooks/useAssistantRequestGuard.js';

const api = import.meta.env.VITE_PROCESSOR_API;
// Each workspace has its own owner-scoped conversation before a media project exists.
export default function WorkspaceAssistant({ context, ownerId, workspace = 'audio', loginHref }) {
  const [opened, setOpened] = useState(false);
  const [id, setId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const guard = useAssistantRequestGuard(id);
  useEffect(() => {
    let current = true;
    if (!ownerId || !opened) return;
    setLoadFailed(false);
    axios.post(`${api}/assistants/workspace`, { workspace }, { ...getHeaders(), timeout: 15000 }).then(response => {
      if (current) setId(response.data.id);
    }).catch(() => { if (current) setLoadFailed(true); });
    return () => { current = false; };
  }, [ownerId, workspace, retry, opened]);

  const start = () => {
    guard.watch({ url: `${api}/assistants/assistant_query_stream?id=${encodeURIComponent(id)}&workspace=${workspace}`,
      statusUrl: `${api}/assistants/assistant_query_status?id=${encodeURIComponent(id)}&workspace=${workspace}&include_messages=true`,
      headers: getHeaders()?.headers,
      onSnapshot: snapshot => {
        setReady(true);
        setMessages(snapshot.sessionMessages);
        setPending(Boolean(snapshot.sessionMessageGenerationPending));
      },
      onStart: () => setPending(true),
      onError: () => { setReady(true); setPending(false); },
    });
  };
  useEffect(() => { if (id) start(); return () => guard.invalidate(); }, [id]);

  const submit = async query => {
    if (!id) return;
    const token = guard.beginRequest();
    setPending(true); setLoadFailed(false);
    await guard.submit({ url: `${api}/assistants/submit_assistant_query`,
      payload: { id, query, workspace, assistantContext: context,
        stream: true, client_request_id: crypto.randomUUID(), assistantSessionVersion: token.serverVersion },
      headers: getHeaders()?.headers,
      onResponse: () => { if (guard.isCurrent(token)) start(); },
      onStart: () => setPending(true),
      onError: () => setPending(false),
    });
  };
  return <AssistantHome
    sessionId={id} workspace={workspace} loginHref={loginHref} hasCreateDraft={Boolean(context?.draft?.trim())}
    sessionMessages={messages} isAssistantQueryGenerating={pending || (opened && !ready && !loadFailed)}
    onOpen={() => setOpened(true)}
    deliveryError={loadFailed ? { message: 'Unable to load. Please try again.', retryable: true } : guard.error}
    onRetryDelivery={loadFailed ? () => setRetry(value => value + 1) : guard.retry}
    submitAssistantQuery={submit} onSessionMessagesChange={setMessages} onAssistantQueryGeneratingChange={setPending}
    onSessionCleared={guard.invalidate} />;
}
