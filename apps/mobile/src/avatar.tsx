import type { MeDto } from '@friday/contracts';
import { Image, Text, View } from 'react-native';
import { theme as t, type } from './theme';

/** The person's picture, or their initials on ink when they have none. Same as the website. */
export function MemberAvatar({
  member,
  size = 56,
}: {
  member: Pick<MeDto['member'], 'displayName' | 'avatar'> | undefined;
  size?: number;
}) {
  const frame = {
    width: size,
    height: size,
    borderRadius: size / 2,
    overflow: 'hidden' as const,
    backgroundColor: t.ink,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  if (member?.avatar)
    return (
      <View style={frame}>
        <Image source={{ uri: member.avatar }} style={{ width: size, height: size }} />
      </View>
    );
  return (
    <View style={frame}>
      <Text style={[type.title, { color: t.brandInk, fontSize: size * 0.36 }]}>
        {initials(member?.displayName ?? '')}
      </Text>
    </View>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '·';
