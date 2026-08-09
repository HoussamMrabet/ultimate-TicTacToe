import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { colors } from '@utt/tokens';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../global.css';

/**
 * Root layout.
 *
 * The QueryClient is created inside state rather than at module scope: a
 * module-level client is shared across Fast Refresh reloads in development and
 * across tests, which leaks cached data between them.
 */
export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Mobile networks drop constantly; a couple of retries with backoff
            // is the difference between a working app on a train and a broken one.
            retry: 2,
            staleTime: 30_000,
            // Live game state arrives over the socket, not by polling.
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.slate },
            headerTintColor: colors.chalk,
            contentStyle: { backgroundColor: colors.void },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="index" options={{ title: 'Ultimate Tic-Tac-Toe' }} />
          <Stack.Screen name="play/local" options={{ title: 'Pass and play' }} />
          <Stack.Screen name="play/ai" options={{ title: 'Play the bot' }} />
        </Stack>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
