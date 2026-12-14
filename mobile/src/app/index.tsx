import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalizeBaseUrl } from '../api';
import { API_BASE_URL, ROLES } from '../config';
import { useSession } from '../session';
import { colors } from '../theme';
import type { Role } from '../types';

const ROLE_BLURBS: Record<Role, string> = {
  RESPONDER: 'Field responder — capture incidents, post updates',
  INCIDENT_LEAD: 'Leads the incident & war room',
  VIEWER: 'Read-only observer',
};

/** Screen 1 — Role Login / Server Config. */
export default function LoginScreen() {
  const { baseUrl, role: savedRole, accessToken, loginWithRole } = useSession();
  const [serverUrl, setServerUrl] = useState(baseUrl || API_BASE_URL);
  const [busyRole, setBusyRole] = useState<Role | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNote, setLoginNote] = useState<string | null>(null);

  const handleLogin = async (role: Role) => {
    const url = normalizeBaseUrl(serverUrl) || API_BASE_URL;
    setServerUrl(url);
    setBusyRole(role);
    setLoginError(null);
    setLoginNote(null);
    try {
      // Real JWT login — POST {url}/api/auth/login, token saved to state + AsyncStorage.
      await loginWithRole(role, url);
    } catch (e) {
      // Surface the failure in a banner and stay on this screen: navigating on
      // without a token would just make every /api/incidents call fail with 401.
      setLoginError(
        `Login failed as ${role}: ${(e as Error).message} ` +
          'Check the Backend URL above (emulator: 10.0.2.2, physical device: your PC’s LAN IP) and that the backend is running.',
      );
      setBusyRole(null);
      return;
    }
    setLoginNote(`✅ Logged in as ${role} — access_token saved. Sending it as Authorization: Bearer on all API calls.`);
    setBusyRole(null);
    router.push('/incidents');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.logo}>⚡ PulseSync RCA</Text>
          <Text style={styles.subtitle}>Mobile incident capture &amp; live war room</Text>

          <View style={styles.card}>
            <Text style={styles.label}>Backend URL</Text>
            <TextInput
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://10.0.2.2:8000"
              placeholderTextColor={colors.muted}
              style={styles.input}
              returnKeyType="done"
            />
            <Text style={styles.hint}>
              Android Emulator: <Text style={styles.mono}>http://10.0.2.2:8000</Text>
              {'\n'}Physical device (same Wi-Fi): <Text style={styles.mono}>http://&lt;PC-LAN-IP&gt;:8000</Text>
              {'\n'}Default from src/config.ts: <Text style={styles.mono}>{API_BASE_URL}</Text>
            </Text>
            <Pressable onPress={() => setServerUrl(API_BASE_URL)} style={styles.resetBtn}>
              <Text style={styles.resetBtnText}>Reset to emulator default</Text>
            </Pressable>
            {accessToken ? (
              <Text style={styles.savedSession}>
                Saved session: role <Text style={styles.mono}>{savedRole ?? '—'}</Text> with a stored access_token
                (re-login below to refresh it).
              </Text>
            ) : null}
          </View>

          {loginError ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <Text style={styles.errorBannerTitle}>⚠️ Login failed</Text>
              <Text style={styles.errorBannerText}>{loginError}</Text>
            </View>
          ) : null}
          {loginNote ? <Text style={styles.probeNote}>{loginNote}</Text> : null}

          <Text style={styles.sectionTitle}>Sign in with a role (1-click)</Text>
          {ROLES.map((role) => (
            <Pressable
              key={role}
              disabled={busyRole !== null}
              onPress={() => handleLogin(role)}
              style={[styles.roleButton, busyRole === role && styles.roleButtonBusy]}>
              {busyRole === role ? (
                <ActivityIndicator color={colors.accentText} />
              ) : (
                <>
                  <Text style={styles.roleButtonTitle}>{role}</Text>
                  <Text style={styles.roleButtonBlurb}>{ROLE_BLURBS[role]}</Text>
                </>
              )}
            </Pressable>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: 20, gap: 14, flexGrow: 1, justifyContent: 'center' },
  logo: { color: colors.text, fontSize: 32, fontWeight: '900', textAlign: 'center' },
  subtitle: { color: colors.muted, fontSize: 15, textAlign: 'center', marginBottom: 8 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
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
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  mono: { color: colors.accent, fontWeight: '700' },
  resetBtn: { alignSelf: 'flex-start' },
  resetBtnText: { color: colors.accent, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  probeNote: { color: colors.ok, fontSize: 13, lineHeight: 18 },
  savedSession: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  errorBanner: {
    backgroundColor: '#3A1620',
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  errorBannerTitle: { color: colors.danger, fontSize: 14, fontWeight: '900' },
  errorBannerText: { color: colors.text, fontSize: 13, lineHeight: 18 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 6 },
  roleButton: {
    backgroundColor: colors.accent,
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 18,
    gap: 2,
    alignItems: 'center',
  },
  roleButtonBusy: { opacity: 0.7 },
  roleButtonTitle: { color: colors.accentText, fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
  roleButtonBlurb: { color: colors.accentText, fontSize: 13, opacity: 0.8 },
});
