import { type Attachment, mediaKind } from '@friday/contracts';
import {
  DownloadSimpleIcon as Download,
  FileTextIcon as FileText,
  MusicNotesIcon as Music,
  PlayIcon as Play,
  XIcon as X,
} from 'phosphor-react-native';
import { createContext, type ReactNode, use, useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClient } from './client';
import { font, theme as t, themed, type } from './theme';
import { Press } from './ui';

/** A picture to show full screen: where it is and what it's called. */
export type Picture = { uri: string; name: string };

const ViewerContext = createContext<(pictures: Picture[], index: number) => void>(() => {});

/** Opens pictures full screen, one at a time, swiping between them. */
export const useViewer = () => use(ViewerContext);

/** Holds the full-screen viewer for everything inside it. */
export function MediaViewer({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ pictures: Picture[]; index: number } | null>(null);
  const show = useCallback((pictures: Picture[], index: number) => {
    if (pictures.length) setOpen({ pictures, index });
  }, []);
  return (
    <ViewerContext value={show}>
      {children}
      <Modal
        visible={!!open}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setOpen(null)}
      >
        {open && <Lightbox {...open} onClose={() => setOpen(null)} />}
      </Modal>
    </ViewerContext>
  );
}

function Lightbox(props: { pictures: Picture[]; index: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(props.index);
  const current = props.pictures[at];
  return (
    <View style={styles.lightbox}>
      <FlatList
        data={props.pictures}
        horizontal
        pagingEnabled
        initialScrollIndex={props.index}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p, i) => `${i}:${p.uri}`}
        onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item }) => (
          <Pressable onPress={props.onClose} style={{ width, height }}>
            <Image
              source={{ uri: item.uri }}
              style={{ width, height }}
              resizeMode="contain"
              accessibilityLabel={item.name}
            />
          </Pressable>
        )}
      />
      <View style={[styles.lightboxBar, { top: insets.top + 8 }]}>
        <Text style={styles.lightboxName} numberOfLines={1}>
          {current?.name}
          {props.pictures.length > 1 ? `  ·  ${at + 1} of ${props.pictures.length}` : ''}
        </Text>
        {current && /^https?:/.test(current.uri) && (
          <LightboxButton
            label={`Save ${current.name}`}
            onPress={() => void Linking.openURL(withDownload(current.uri))}
          >
            <Download size={20} color="#fff" />
          </LightboxButton>
        )}
        <LightboxButton label="Close" onPress={props.onClose}>
          <X size={20} color="#fff" />
        </LightboxButton>
      </View>
    </View>
  );
}

function LightboxButton(props: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Press
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={6}
      scaleTo={0.92}
      style={styles.lightboxButton}
    >
      {props.children}
    </Press>
  );
}

const withDownload = (uri: string) => `${uri}${uri.includes('?') ? '&' : '?'}download=1`;

export const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** A file's full address, for an attachment or a path Friday wrote in a reply. */
export function useFileUri() {
  const { api } = useClient();
  return useCallback((url: string) => (url.startsWith('/') ? api.fileUrl({ url }) : url), [api]);
}

/**
 * What came with a message: pictures you can tap to see full screen, and every other file as a
 * chip that opens in the phone's own player or viewer.
 */
export function Attachments({
  items,
  align = 'start',
}: {
  items: readonly Attachment[];
  align?: 'start' | 'end';
}) {
  const uri = useFileUri();
  const view = useViewer();
  const pictures = useMemo(
    () =>
      items
        .filter((a) => mediaKind(a.mime) === 'image')
        .map((a) => ({ uri: uri(a.url), name: a.name })),
    [items, uri],
  );
  const files = items.filter((a) => mediaKind(a.mime) !== 'image');
  if (!items.length) return null;
  const alignItems = align === 'end' ? 'flex-end' : 'flex-start';
  return (
    <View style={{ gap: 6, alignItems }}>
      {pictures.length === 1 && pictures[0] ? (
        <Photo picture={pictures[0]} onPress={() => view(pictures, 0)} />
      ) : pictures.length > 1 ? (
        <View style={[styles.grid, { justifyContent: alignItems }]}>
          {pictures.map((p, i) => (
            <Press
              key={p.uri}
              accessibilityLabel={`Open ${p.name}`}
              onPress={() => view(pictures, i)}
              scaleTo={0.97}
            >
              <Image source={{ uri: p.uri }} style={styles.tile} accessibilityIgnoresInvertColors />
            </Press>
          ))}
        </View>
      ) : null}
      {files.map((a) => (
        <FileChip key={a.id} file={a} uri={uri(a.url)} />
      ))}
    </View>
  );
}

/** One picture at its own shape, never taller than a phone screen's half. */
export function Photo({ picture, onPress }: { picture: Picture; onPress: () => void }) {
  const { width: screen } = useWindowDimensions();
  const [ratio, setRatio] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const maxW = Math.min(300, screen * 0.75);
  const maxH = 340;
  const w = ratio ? Math.min(maxW, maxH * ratio) : maxW;
  const h = ratio ? w / ratio : maxW * 0.75;
  if (failed)
    return (
      <View style={[styles.chip, { maxWidth: maxW }]}>
        <FileText size={18} color={t.muted} />
        <Text style={styles.chipName} numberOfLines={1}>
          Couldn't load {picture.name}
        </Text>
      </View>
    );
  return (
    <Press accessibilityLabel={`Open ${picture.name}`} onPress={onPress} scaleTo={0.98}>
      <View style={[styles.photo, { width: w, height: h }]}>
        {!ratio && <ActivityIndicator color={t.muted} style={StyleSheet.absoluteFill} />}
        <Image
          source={{ uri: picture.uri }}
          style={{ width: w, height: h }}
          onLoad={(e) => {
            const { width, height } = e.nativeEvent.source ?? {}; // No source on web.
            if (width && height) setRatio(width / height);
          }}
          onError={() => setFailed(true)}
        />
      </View>
    </Press>
  );
}

/** Video, sound or a document: tap to open it in the app the phone uses for it. */
function FileChip({ file, uri }: { file: Attachment; uri: string }) {
  const kind = mediaKind(file.mime);
  const Icon = kind === 'video' ? Play : kind === 'audio' ? Music : FileText;
  return (
    <Press
      accessibilityLabel={`Open ${file.name}`}
      onPress={() => void Linking.openURL(uri)}
      scaleTo={0.98}
      style={styles.chip}
    >
      <View style={styles.chipIcon}>
        <Icon size={16} color={t.ink} weight={kind === 'video' ? 'fill' : 'regular'} />
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text style={styles.chipName} numberOfLines={1}>
          {file.name}
        </Text>
        <Text style={styles.chipMeta}>
          {kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'File'} · {fileSize(file.size)}
        </Text>
      </View>
    </Press>
  );
}

const styles = themed(() => ({
  lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.96)' },
  lightboxBar: {
    position: 'absolute',
    left: 16,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lightboxName: { flex: 1, fontFamily: font.medium, fontSize: 14, color: 'rgba(255,255,255,0.85)' },
  lightboxButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: { borderRadius: 16, overflow: 'hidden', backgroundColor: t.bubble },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, maxWidth: 300 },
  tile: { width: 120, height: 120, borderRadius: 12, backgroundColor: t.bubble },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 300,
    paddingLeft: 6,
    paddingRight: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: t.bubble,
  },
  chipIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: t.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipName: { ...type.callout, fontSize: 14, color: t.ink },
  chipMeta: { fontFamily: font.regular, fontSize: 12, color: t.muted },
}));
