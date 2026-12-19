import type { MeDto } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { CameraIcon, TrashIcon } from 'phosphor-react-native';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { MemberAvatar } from '../../src/avatar';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { SettingsPage } from '../../src/page';
import { theme as t, type } from '../../src/theme';
import { Button, Field, Press, Row, Section } from '../../src/ui';

export default function Profile() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const save = useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (next) => {
      haptic.success();
      queryClient.setQueryData<MeDto>(['me'], next);
    },
    onError: (e) => Alert.alert('Could not save', e instanceof Error ? e.message : ''),
  });
  const member = me.data?.member;

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    const uri = res.canceled ? undefined : res.assets[0]?.uri;
    if (!uri) return;
    // Square, 256px, WebP: a few kilobytes, the same as the website sends.
    const image = await ImageManipulator.manipulate(uri)
      .resize({ width: 256, height: 256 })
      .renderAsync();
    const out = await image.saveAsync({ format: SaveFormat.WEBP, compress: 0.85, base64: true });
    if (out.base64) save.mutate({ avatar: `data:image/webp;base64,${out.base64}` });
  };

  return (
    <SettingsPage title="Profile">
      <View style={{ alignItems: 'center', gap: 14, paddingTop: 8 }}>
        <Press accessibilityLabel="Choose a picture" onPress={() => void pick()} scaleTo={0.96}>
          <MemberAvatar member={member} size={96} />
          <View
            style={{
              position: 'absolute',
              right: -2,
              bottom: -2,
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: t.raised,
              borderWidth: 3,
              borderColor: t.paper,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CameraIcon size={16} color={t.ink} />
          </View>
        </Press>
        <Text style={[type.footnote, { color: t.muted }]}>
          {save.isPending ? 'Saving…' : 'Shown in Friday on your phone and on the website.'}
        </Text>
      </View>

      <Section title="Picture">
        <Row
          icon={CameraIcon}
          title={member?.avatar ? 'Change picture' : 'Choose a picture'}
          onPress={() => void pick()}
        />
        {member?.avatar ? (
          <Row
            icon={TrashIcon}
            title="Remove picture"
            destructive
            chevron={false}
            onPress={() => save.mutate({ avatar: null })}
          />
        ) : null}
      </Section>

      {member && (
        <Name
          initial={member.displayName}
          onSave={(n) => save.mutate({ displayName: n })}
          busy={save.isPending}
        />
      )}

      {me.data && (
        <Section title="Account">
          <Row title="Business" value={me.data.tenant.name} chevron={false} />
          <Row title="Role" value={me.data.member.role} chevron={false} />
        </Section>
      )}
    </SettingsPage>
  );
}

function Name({
  initial,
  onSave,
  busy,
}: {
  initial: string;
  onSave: (name: string) => void;
  busy: boolean;
}) {
  const [name, setName] = useState(initial);
  const changed = name.trim().length > 0 && name.trim() !== initial;
  return (
    <Section title="Your name" footer="How Friday addresses you, and how your team sees you.">
      <View style={{ padding: 12, gap: 10 }}>
        <Field value={name} onChangeText={setName} maxLength={80} accessibilityLabel="Your name" />
        <Button title="Save" onPress={() => onSave(name.trim())} disabled={!changed} busy={busy} />
      </View>
    </Section>
  );
}
