import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createIncident, dedupeById, fetchIncidents } from '../api';
import { ChipPicker, SeverityBadge } from '../components/ui';
import { SEVERITIES, SERVICES, type ServiceName, type Severity } from '../config';
import { captureGps } from '../location';
import { useSession } from '../session';
import { colors, severityColor } from '../theme';
import type { GpsFix, Incident } from '../types';

interface AttachedPhoto {
  uri: string;
  name: string;
  mimeType?: string;
}

/** Screen 2 — Active Incidents list + Quick Capture ("Report Incident") form. */
export default function IncidentsScreen() {
  const { baseUrl, role, accessToken } = useSession();

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Report form state
  const [title, setTitle] = useState('');
  const [service, setService] = useState<ServiceName>('payment-gateway');
  const [severity, setSeverity] = useState<Severity>('SEV2');
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [photo, setPhoto] = useState<AttachedPhoto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formNote, setFormNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setIncidents(dedupeById(await fetchIncidents(baseUrl, accessToken)));
    } catch (e) {
      setError(
        `Couldn't load incidents from ${baseUrl} — ${(e as Error).message}. ` +
          'Pull to retry, or fix the Backend URL on the login screen.',
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, baseUrl]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onCaptureGps = async () => {
    setGpsBusy(true);
    const fix = await captureGps();
    setGps(fix);
    setGpsBusy(false);
  };

  const setPhotoFromResult = (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setPhoto({
      uri: asset.uri,
      name: asset.fileName ?? 'incident-photo.jpg',
      mimeType: asset.mimeType ?? undefined,
    });
  };

  const onAttachPhoto = () => {
    Alert.alert('Attach Photo', 'Add evidence photo to this report', [
      {
        text: '📷 Take Photo (Camera)',
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            Alert.alert('Camera permission needed', 'Allow camera access to attach a photo.');
            return;
          }
          setPhotoFromResult(
            await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 }),
          );
        },
      },
      {
        text: '🖼️ Choose from Gallery',
        onPress: async () => {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) {
            Alert.alert('Photos permission needed', 'Allow photo access to attach a photo.');
            return;
          }
          setPhotoFromResult(
            await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 }),
          );
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const onSubmit = async () => {
    if (!title.trim()) {
      setFormNote('Enter a title for the incident.');
      return;
    }
    setSubmitting(true);
    setFormNote(null);
    try {
      // Capture GPS on submit if the user didn't tap "Capture GPS" first.
      const fix = gps ?? (await captureGps());
      setGps(fix);
      const created = await createIncident(
        baseUrl,
        {
          title,
          serviceName: service,
          severity,
          latitude: fix.latitude,
          longitude: fix.longitude,
          reportedBy: role ?? 'RESPONDER',
          photo: photo ? { uri: photo.uri, fileName: photo.name, mimeType: photo.mimeType } : null,
        },
        accessToken,
      );
      setTitle('');
      setPhoto(null);
      setFormNote(`✅ Reported${created.id ? ` — incident ${created.id}` : ''}. Opening war room…`);
      setSubmitting(false);
      if (created.id != null) {
        router.push({
          pathname: '/war-room/[incidentId]',
          params: { incidentId: String(created.id) },
        } as never);
      } else {
        void load();
      }
    } catch (e) {
      setSubmitting(false);
      setFormNote(`❌ Submit failed: ${(e as Error).message}`);
    }
  };

  const openWarRoom = (incident: Incident) =>
    router.push({
      pathname: '/war-room/[incidentId]',
      params: { incidentId: String(incident.id) },
    } as never);

  const formHeader = (
    <View style={styles.formCard}>
      <Text style={styles.formTitle}>＋ Report Incident</Text>
      <Text style={styles.sessionLine}>
        Signed in as <Text style={styles.mono}>{role ?? 'RESPONDER'}</Text> · {baseUrl} ·{' '}
        {accessToken ? 'token saved 🔐' : 'no token — log in again'}
      </Text>

      <Text style={styles.label}>Title</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. payment-gateway 5xx spike"
        placeholderTextColor={colors.muted}
        style={styles.input}
        returnKeyType="done"
      />

      <ChipPicker label="Service Name" options={SERVICES} value={service} onChange={setService} />

      <ChipPicker
        label="Severity"
        options={SEVERITIES}
        value={severity}
        onChange={setSeverity}
        colorFor={severityColor}
      />

      <View style={styles.row}>
        <Pressable onPress={onCaptureGps} disabled={gpsBusy} style={[styles.secondaryBtn, styles.flex]}>
          <Text style={styles.secondaryBtnText}>
            {gpsBusy ? 'Capturing GPS…' : '📍 Capture GPS'}
          </Text>
        </Pressable>
        <Pressable onPress={onAttachPhoto} style={[styles.secondaryBtn, styles.flex]}>
          <Text style={styles.secondaryBtnText}>📎 Attach Photo</Text>
        </Pressable>
      </View>

      {gps ? (
        <Text style={styles.gpsLine}>
          GPS: {gps.latitude.toFixed(4)}, {gps.longitude.toFixed(4)}
          {gps.source === 'mocked' ? `  (mocked Bengaluru${gps.note ? ` — ${gps.note}` : ''})` : '  (device fix)'}
        </Text>
      ) : (
        <Text style={styles.gpsLine}>No GPS yet — falls back to mocked Bengaluru (12.9716, 77.5946) if capture fails.</Text>
      )}

      {photo ? (
        <View style={styles.photoRow}>
          <Image source={{ uri: photo.uri }} style={styles.photoThumb} />
          <Text style={styles.photoFileName} numberOfLines={1}>
            {photo.name}
          </Text>
          <Pressable onPress={() => setPhoto(null)}>
            <Text style={styles.removePhoto}>Remove</Text>
          </Pressable>
        </View>
      ) : null}

      {formNote ? <Text style={styles.formNote}>{formNote}</Text> : null}

      <Pressable onPress={onSubmit} disabled={submitting} style={[styles.submitBtn, submitting && styles.disabled]}>
        {submitting ? (
          <ActivityIndicator color={colors.accentText} />
        ) : (
          <Text style={styles.submitBtnText}>Submit Incident</Text>
        )}
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          data={incidents}
          keyExtractor={(item, idx) => (item.id || String(idx)).toString()}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <>
              {formHeader}
              <Text style={styles.listTitle}>Active Incidents</Text>
              {error ? <Text style={styles.errorText}>{error}</Text> : null}
            </>
          }
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
            ) : (
              <Text style={styles.emptyText}>
                {error ? 'No incidents loaded.' : 'No active incidents yet — report the first one above.'}
              </Text>
            )
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => openWarRoom(item)} style={styles.incidentCard}>
              <View style={styles.incidentTopRow}>
                <Text style={styles.incidentTitle} numberOfLines={2}>
                  {item.title ?? `Incident ${item.id}`}
                </Text>
                <SeverityBadge severity={item.severity} />
              </View>
              <Text style={styles.incidentMeta}>
                {item.service_name ?? item.service ?? '—'}
                {item.status ? ` · ${item.status}` : ''}
                {item.created_at ? ` · ${item.created_at}` : ''}
              </Text>
              <Text style={styles.openHint}>Tap to open live war room →</Text>
            </Pressable>
          )}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  listContent: { padding: 16, gap: 12, paddingBottom: 40 },
  formCard: {
    backgroundColor: colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    marginBottom: 16,
  },
  formTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  sessionLine: { color: colors.muted, fontSize: 12 },
  mono: { color: colors.accent, fontWeight: '700' },
  label: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  input: {
    backgroundColor: colors.bg,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  secondaryBtnText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  gpsLine: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  photoThumb: { width: 56, height: 56, borderRadius: 10, backgroundColor: colors.cardBorder },
  photoFileName: { color: colors.text, flex: 1, fontSize: 13 },
  removePhoto: { color: colors.danger, fontWeight: '700', fontSize: 13 },
  formNote: { color: colors.sev2, fontSize: 13, lineHeight: 18 },
  submitBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitBtnText: { color: colors.accentText, fontSize: 15, fontWeight: '900' },
  disabled: { opacity: 0.6 },
  listTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 4 },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 18, marginBottom: 8 },
  emptyText: { color: colors.muted, fontSize: 14, textAlign: 'center', marginTop: 16 },
  incidentCard: {
    backgroundColor: colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  incidentTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  incidentTitle: { color: colors.text, fontSize: 16, fontWeight: '800', flex: 1 },
  incidentMeta: { color: colors.muted, fontSize: 13 },
  openHint: { color: colors.accent, fontSize: 12, fontWeight: '700', marginTop: 2 },
});
