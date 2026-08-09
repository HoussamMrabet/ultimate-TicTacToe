import * as SecureStore from 'expo-secure-store';

/**
 * Token storage on device.
 *
 * `expo-secure-store` backs onto the iOS Keychain and Android Keystore, which
 * are hardware-backed where the device supports it. `AsyncStorage` — the
 * default most React Native tutorials reach for — is plain unencrypted files in
 * the app sandbox, readable on a rooted or jailbroken device and often included
 * in device backups.
 *
 * This is the one place where the mobile app's auth differs from the web's, and
 * the reason it has to: the web keeps its session in an httpOnly cookie that
 * JavaScript cannot read at all, which is strictly stronger. React Native has
 * no cookie jar, so the Keychain is the closest equivalent available.
 */
const SESSION_KEY = 'utt.session.token';

export async function storeSessionToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, token, {
    // Not synced to iCloud, and unavailable until the device has been unlocked
    // once after boot — a background refresh should not be able to read it from
    // a locked phone.
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function readSessionToken(): Promise<string | null> {
  return SecureStore.getItemAsync(SESSION_KEY);
}

export async function clearSessionToken(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
