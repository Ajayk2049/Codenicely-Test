import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  dedupeById,
  eventText,
  fetchIncidentEvents,
  incidentWsUrl,
  isToolCall,
  postIncidentEvent,
  toolNameOf,
} from '../../api';
import { ToolBadge } from '../../components/ui';
import { useSession } from '../../session';
import { colors } from '../../theme';
import type { TimelineEvent } from '../../types';

type WsStatus = 'connecting' | 'open' | 'closed' | 'error';

let localSeq = 0;
function localEvent(message: string, role: string | null): TimelineEvent {
  localSeq += 1;
  return {
    id: `local-${Date.now()}-${localSeq}`,
    message,
    kind: 'status_update',
    role: role ?? undefined,
    created_at: new Date().toISOString(),
  };
}

/** Screen 3 — Mobile Live War-Room for one incident (WebSocket timeline + quick update bar). */
export default function WarRoomScreen() {
  const params = useLocalSearchParams<{ incidentId?: string }>();
  const incidentId = String(params.incidentId ?? '');
  const { baseUrl, role, accessToken } = useSession();

  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
  const wsUrl = useMemo(
    () => (incidentId ? incidentWsUrl(baseUrl, incidentId, accessToken) : ''),
    [accessToken, baseUrl, incidentId],
  );
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [connectionKey, setConnectionKey] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);

  // Append one timeline event (API or WebSocket), deduplicated by id:
  // an incoming event whose id already exists replaces it instead of duplicating.
  const appendEvent = useCallback((event: TimelineEvent) => {
    setEvents((prev) => dedupeById([...prev, event]));
  }, []);

  // Seed with persisted events (best-effort), then stream live ones over WS.
  useEffect(() => {
    if (!incidentId) return;
    let cancelled = false;
    fetchIncidentEvents(baseUrl, incidentId, accessToken)
      .then((seed) => {
        // Merge (don't replace) so live WS events that arrived first survive,
        // deduplicated by id against whatever is already in the timeline.
        if (!cancelled && seed.length) setEvents((prev) => dedupeById([...seed, ...prev]));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [accessToken, baseUrl, incidentId]);

  useEffect(() => {
    if (!incidentId) return;

    const socket = new WebSocket(wsUrl);
    socketRef.current = socket;

    socket.onopen = () => setWsStatus('open');
    socket.onerror = () => setWsStatus('error');
    socket.onclose = () => setWsStatus((s) => (s === 'open' || s === 'connecting' ? 'closed' : s));
    socket.onmessage = (message) => {
      const raw = typeof message.data === 'string' ? message.data : '';
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as TimelineEvent | TimelineEvent[];
        if (Array.isArray(parsed)) parsed.forEach(appendEvent);
        else appendEvent(parsed);
      } catch {
        appendEvent({ message: raw, created_at: new Date().toISOString() });
      }
    };

    return () => {
      socket?.close();
      socketRef.current = null;
    };
  }, [appendEvent, connectionKey, incidentId, wsUrl]);

  const reconnect = () => {
    setWsStatus('connecting');
    setConnectionKey((k) => k + 1);
  };

  const sendUpdate = async () => {
    const text = draft.trim();
    if (!text || !incidentId) return;
    setSendError(null);
    setSending(true);
    appendEvent(localEvent(text, role)); // optimistic — shows instantly in the field
    try {
      const saved = await postIncidentEvent(baseUrl, incidentId, text, role ?? 'RESPONDER', accessToken);
      if (saved && typeof saved === 'object' && Object.keys(saved).length) {
        // Swap the optimistic local- copy for the saved server event, deduped by id
        // (covers the case where the same event also arrives over the WebSocket).
        setEvents((prev) =>
          dedupeById([...prev.filter((e) => !String(e.id ?? '').startsWith('local-')), saved]),
        );
      }
      setDraft('');
    } catch (e) {
      setSendError(`Couldn't post update: ${(e as Error).message} (kept locally — reconnect & resend if needed)`);
    } finally {
      setSending(false);
    }
  };

  const statusColor =
    wsStatus === 'open' ? colors.ok : wsStatus === 'connecting' ? colors.sev2 : colors.danger;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Text style={styles.incidentLine}>
            Incident <Text style={styles.mono}>{incidentId}</Text> · as {role ?? 'RESPONDER'}
          </Text>
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: statusColor }]} />
            <Text style={styles.statusText}>
              {wsStatus === 'open'
                ? 'Live'
                : wsStatus === 'connecting'
                  ? 'Connecting…'
                  : wsStatus === 'error'
                    ? 'Socket error'
                    : 'Disconnected'}
            </Text>
            <Pressable onPress={reconnect} style={styles.reconnectBtn}>
              <Text style={styles.reconnectText}>Reconnect</Text>
            </Pressable>
          </View>
          <Text style={styles.wsUrl} numberOfLines={1}>
            {wsUrl}
          </Text>
        </View>

        <FlatList
          data={events}
          keyExtractor={(item, idx) => (item.id || String(idx)).toString()}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              {wsStatus === 'connecting' ? <ActivityIndicator color={colors.accent} /> : null}
              <Text style={styles.emptyText}>
                Waiting for live events on ws://…/ws/incidents/{incidentId}
                {'\n'}AI agent tool calls will appear as badges here in real time.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const tool = toolNameOf(item);
            const showTool = isToolCall(item) || tool;
            return (
              <View style={styles.eventCard}>
                {showTool ? <ToolBadge label={tool ?? 'AI agent tool call'} /> : null}
                <Text style={styles.eventText}>{eventText(item)}</Text>
                <Text style={styles.eventMeta}>
                  {(item.role ?? item.author ?? '').toString()}
                  {item.created_at || item.timestamp
                    ? ` · ${String(item.created_at ?? item.timestamp)}`
                    : ''}
                </Text>
              </View>
            );
          }}
        />

        {sendError ? <Text style={styles.sendError}>{sendError}</Text> : null}

        {/* Quick field status update bar */}
        <View style={styles.updateBar}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Field update… e.g. DB failover started"
            placeholderTextColor={colors.muted}
            style={styles.updateInput}
            returnKeyType="send"
            onSubmitEditing={sendUpdate}
          />
          <Pressable onPress={sendUpdate} disabled={sending || !draft.trim()} style={[styles.sendBtn, (!draft.trim() || sending) && styles.sendBtnDisabled]}>
            <Text style={styles.sendBtnText}>{sending ? '…' : 'Send'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    padding: 14,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  incidentLine: { color: colors.text, fontSize: 16, fontWeight: '800' },
  mono: { color: colors.accent },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { color: colors.text, fontSize: 13, fontWeight: '700', flex: 1 },
  reconnectBtn: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  reconnectText: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  wsUrl: { color: colors.muted, fontSize: 11 },
  list: { padding: 14, gap: 10, paddingBottom: 20 },
  empty: { alignItems: 'center', gap: 12, marginTop: 32, paddingHorizontal: 24 },
  emptyText: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  eventCard: {
    backgroundColor: colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  eventText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  eventMeta: { color: colors.muted, fontSize: 12 },
  sendError: { color: colors.danger, fontSize: 12, paddingHorizontal: 14, paddingBottom: 6 },
  updateBar: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    backgroundColor: colors.card,
    alignItems: 'center',
  },
  updateInput: {
    flex: 1,
    backgroundColor: colors.bg,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sendBtn: { backgroundColor: colors.accent, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 13 },
  sendBtnDisabled: { opacity: 0.45 },
  sendBtnText: { color: colors.accentText, fontSize: 15, fontWeight: '900' },
});
