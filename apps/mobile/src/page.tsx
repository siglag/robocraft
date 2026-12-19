import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { Screen } from './ui';

/** A settings page: its title in the header, then its sections, scrolling. */
export function SettingsPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 28, paddingBottom: 48 }}>
        {children}
      </ScrollView>
    </Screen>
  );
}
