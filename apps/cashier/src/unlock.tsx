import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApi } from './api';
import { Dots, PinPad } from './pin-pad';
import { useSession } from './session';
import { c } from './theme';
import { Button, Sheet, T, useViewport } from './ui';

/** The owner's way into the back office: their PIN on the till itself (4 to 8 digits). */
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

  const submit = async (value = pin) => {
    if (value.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.unlock(value);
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

  const onChange = (v: string) => {
    setPin(v);
    setError(null);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Owner" width={420}>
      <View style={{ gap: compact || short ? 10 : 18, alignItems: 'center' }}>
        <T color={c.ink2} style={{ textAlign: 'center' }}>
          Enter your PIN to open the back office.
        </T>
        <Dots length={Math.max(4, Math.min(8, pin.length || 4))} filled={pin.length} />
        <T v="small" color={c.bad} style={{ minHeight: 19, textAlign: 'center' }}>
          {error ?? ''}
        </T>
        <PinPad value={pin} onChange={onChange} max={8} />
        <View style={{ width: '100%', maxWidth: 312 }}>
          <Button
            label="Unlock"
            kind="primary"
            busy={busy}
            disabled={pin.length < 4 || busy}
            onPress={() => void submit()}
          />
        </View>
      </View>
    </Sheet>
  );
}
