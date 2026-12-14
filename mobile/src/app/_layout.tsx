import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { SessionProvider } from '../session';
import { colors } from '../theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: colors.bg },
        }}>
        <Stack.Screen name="index" options={{ title: 'PulseSync RCA', headerShown: false }} />
        <Stack.Screen name="incidents" options={{ title: 'Active Incidents' }} />
        <Stack.Screen name="war-room/[incidentId]" options={{ title: 'Live War Room' }} />
      </Stack>
    </SessionProvider>
  );
}
