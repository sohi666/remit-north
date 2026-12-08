/** App lock for saved payroll: Face ID / Touch ID / fingerprint, falling back to the device passcode. */
import * as LocalAuthentication from 'expo-local-authentication';

/** True when the device has a passcode or biometrics enrolled (otherwise the lock cannot work). */
export async function canLock(): Promise<boolean> {
  try {
    return (await LocalAuthentication.getEnrolledLevelAsync()) > LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

export async function authenticate(promptMessage: string, cancelLabel: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel, disableDeviceFallback: false });
    return r.success;
  } catch {
    return false;
  }
}
