import { useCallback, useState } from 'react';
import { useAssistantRequestGuard } from './useAssistantRequestGuard.js';

function emptyConversation(sessionId) {
  return { scope: { sessionId }, sessionMessages: [], isAssistantQueryGenerating: false };
}

export function useProjectAssistant(sessionId) {
  const assistantRequestGuard = useAssistantRequestGuard(sessionId);
  const [conversation, setConversation] = useState(() => emptyConversation(sessionId));
  const { scope } = conversation;
  if (scope.sessionId !== sessionId) {
    // React retries this render before committing children for the next project.
    setConversation(emptyConversation(sessionId));
  }

  // Each callback belongs to one visit, including when navigating A → B → A.
  const setSessionMessages = useCallback(sessionMessages => {
    setConversation(current => current.scope === scope ? { ...current, sessionMessages } : current);
  }, [scope]);
  const setIsAssistantQueryGenerating = useCallback(isAssistantQueryGenerating => {
    setConversation(current => current.scope === scope ? { ...current, isAssistantQueryGenerating } : current);
  }, [scope]);

  return {
    assistantRequestGuard, sessionMessages: conversation.sessionMessages, setSessionMessages,
    isAssistantQueryGenerating: conversation.isAssistantQueryGenerating, setIsAssistantQueryGenerating,
  };
}
