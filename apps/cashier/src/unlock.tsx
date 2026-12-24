import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApi } from './api';
import { Dots, PinPad } from './pin-pad';
import { useSession } from './session';
import { c } from './theme';
import { Sheet, T, useViewport } from './ui';

/** The owner's way into the back office: their PIN on the till itself. */
export function UnlockSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const { unlocked } = useSession();
  const { compact, short } = useViewport();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setPin('');
      setError(null);
    }
  }, [open]);

  const tryPin = async (v: string) => {
    setPin(v);
    setError(null);
    if (v.length < 6 || busy) return;
    setBusy(true);
    try {
      const res = await api.unlock(v);
      unlocked(res.token, res.expiresAt);
      onClose();
      router.push('/owner');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again');
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Owner" width={420}>
      <View style={{ gap: compact || short ? 10 : 18, alignItems: 'center' }}>
        <T color={c.ink2} style={{ textAlign: 'center' }}>
          Enter your PIN to open the back office.
        </T>
        <Dots length={6} filled={pin.length} />
        <T v="small" color={c.bad} style={{ minHeight: 19, textAlign: 'center' }}>
          {error ?? ''}
        </T>
        <PinPad value={pin} onChange={tryPin} />
      </View>
    </Sheet>
  );
}
