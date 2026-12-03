import { useCallback, useEffect, useRef, useState } from 'react';

import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { titleFrom, tutorRepo, type Conversation, type TutorMessage } from '@/database/repositories/tutor';
import { activeModelLabel, AiError, isAbort, streamChat, type ChatMessage, type ContentPart } from '@/services/ai/client';
import { buildMaterial, summarize, type MaterialItem } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import { readableError } from '@/stores/overlayStore';

import { loadPersonalisation } from '@/features/personal/context';

import { needsReasoning, tutorInstructions } from './prompts';

/** How many earlier messages are sent back as context. */
const HISTORY_LIMIT = 30;

export type LiveAnswer = {
  messageId: string;
  text: string;
  phase: 'preparing' | 'streaming';
  progress: string | null;
  /** The model the server picked, once it has (shown while the answer streams). */
  model?: string | null;
};

function today(): string {
  return new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * Sends tutor messages and streams answers into a conversation. The
 * conversation's material is rebuilt and attached to every request (so
 * follow-ups keep their context); photos are sent only with the message they
 * were attached to and are kept in memory for retries during this session.
 */
export function useTutorChat(conversation: Conversation | null, messages: TutorMessage[]) {
  const [live, setLive] = useState<LiveAnswer | null>(null);
  const controller = useRef<AbortController | null>(null);
  const photos = useRef(new Map<string, MaterialItem[]>());

  // Stop any answer in flight when leaving the conversation.
  useEffect(() => () => controller.current?.abort(), [conversation?.id]);

  const generate = useCallback(
    async (conv: Conversation, history: TutorMessage[], userMessage: TutorMessage, attachedPhotos: MaterialItem[]) => {
      const assistantId = await mutate(['conversations'], () =>
        tutorRepo.addMessage(db(), { conversationId: conv.id, role: 'assistant', content: '', status: 'streaming' }),
      );
      const abort = new AbortController();
      controller.current = abort;
      setLive({ messageId: assistantId, text: '', phase: 'preparing', progress: null });

      let text = '';
      let model: string | null = null;
      let lastFlush = 0;
      const flush = (force = false) => {
        const now = Date.now();
        if (!force && now - lastFlush < 60) return;
        lastFlush = now;
        setLive({ messageId: assistantId, text, phase: 'streaming', progress: null, model });
      };

      try {
        const material = conv.context.length
          ? await buildMaterial(conv.context, (progress) => setLive((l) => (l ? { ...l, progress } : l)))
          : null;
        const photoParts = attachedPhotos.length ? (await buildMaterial(attachedPhotos)).parts : [];

        const earlier = history
          .filter((m) => m.id !== userMessage.id && m.content.trim() && (m.status === 'complete' || m.status === 'stopped'))
          .slice(-HISTORY_LIMIT);
        const request: ChatMessage[] = earlier.map((m) => ({
          role: m.role,
          content: [{ type: 'text', text: m.role === 'assistant' && m.status === 'stopped' ? `${m.content}\n\n[answer was stopped early]` : m.content }],
        }));
        const current: ContentPart[] = [...photoParts, { type: 'text', text: userMessage.content || 'Please look at the attached material.' }];
        request.push({ role: 'user', content: current });
        // The material goes at the start of the first message, so it reads as shared context.
        if (material?.parts.length) {
          const first = request[0]!;
          if (first.role === 'user') first.content = [...material.parts, ...first.content];
          else request.unshift({ role: 'user', content: material.parts });
        }

        if (abort.signal.aborted) throw new AiError('aborted', 'Stopped');
        setLive({ messageId: assistantId, text: '', phase: 'streaming', progress: null });
        const result = await streamChat({
          instructions: tutorInstructions({
            mode: conv.mode,
            courseName: conv.courseName,
            hasMaterial: !!material?.parts.length,
            today: today(),
            personal: await loadPersonalisation(db(), conv.courseId),
          }),
          messages: request,
          reasoning: needsReasoning(conv.mode) ? 'medium' : undefined,
          task: 'tutor',
          signal: abort.signal,
          onStart: (active) => {
            model = activeModelLabel(active);
            setLive({ messageId: assistantId, text, phase: 'streaming', progress: null, model });
          },
          onDelta: (d) => {
            text += d;
            flush();
          },
        });
        await mutate(['conversations'], async () => {
          await tutorRepo.finishMessage(db(), assistantId, {
            content: result.text,
            status: 'complete',
            model: result.model,
            tokensIn: result.usage.inputTokens,
            tokensOut: result.usage.outputTokens,
          });
          await aiUsageRepo.record(db(), conv.mode === 'study_guide' ? 'study_guide' : 'tutor', result.model, result.usage);
        });
      } catch (e) {
        const stopped = isAbort(e);
        await mutate(['conversations'], () =>
          tutorRepo.finishMessage(db(), assistantId, {
            content: text,
            status: stopped ? 'stopped' : 'error',
            error: stopped ? null : readableError(e),
          }),
        ).catch(() => undefined);
      } finally {
        if (controller.current === abort) controller.current = null;
        setLive(null);
      }
    },
    [],
  );

  const send = useCallback(
    async (text: string, attachedPhotos: MaterialItem[]) => {
      if (!conversation || controller.current) return;
      const trimmed = text.trim();
      const lines = summarize([...conversation.context, ...attachedPhotos]);
      const userId = await mutate(['conversations'], async () => {
        const id = await tutorRepo.addMessage(db(), {
          conversationId: conversation.id,
          role: 'user',
          content: trimmed,
          attachments: lines.length ? { lines, images: attachedPhotos.length || undefined } : null,
        });
        if (!messages.length && (conversation.title === 'New conversation' || !conversation.title)) {
          await tutorRepo.update(db(), conversation.id, { title: titleFrom(trimmed || lines[0] || '') });
        }
        return id;
      });
      if (attachedPhotos.length) photos.current.set(userId, attachedPhotos);
      const userMessage: TutorMessage = {
        id: userId,
        conversationId: conversation.id,
        role: 'user',
        content: trimmed,
        attachments: null,
        status: 'complete',
        model: null,
        error: null,
        tokensIn: null,
        tokensOut: null,
        createdAt: Date.now(),
      };
      await generate(conversation, messages, userMessage, attachedPhotos);
    },
    [conversation, messages, generate],
  );

  /** Re-runs the answer to the last user message (replacing a failed or unwanted answer). */
  const retry = useCallback(async () => {
    if (!conversation || controller.current) return;
    const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
    if (lastUserIndex < 0) return;
    const userMessage = messages[lastUserIndex]!;
    const after = messages.slice(lastUserIndex + 1);
    await mutate(['conversations'], async () => {
      for (const m of after) await tutorRepo.deleteMessage(db(), m.id);
    });
    // Photos are kept in memory only; after a restart a retry goes without them.
    await generate(conversation, messages.slice(0, lastUserIndex), userMessage, photos.current.get(userMessage.id) ?? []);
  }, [conversation, messages, generate]);

  const stop = useCallback(() => controller.current?.abort(), []);

  return { live, send, retry, stop, busy: live !== null };
}
