import { type Attachment, mediaKind } from '@friday/contracts';
import {
  CaretLeftIcon,
  CaretRightIcon,
  DownloadSimpleIcon,
  FileIcon,
  FilePdfIcon,
  FileTextIcon,
  FileZipIcon,
  XIcon,
} from '@phosphor-icons/react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { API_URL } from '../lib/session';

/** A file's address: attachments carry a path on the API; links in text may be full URLs. */
export const fileSrc = (url: string) => (url.startsWith('/') ? `${API_URL}${url}` : url);

/** "2.4 MB", "830 KB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export interface Viewable {
  readonly src: string;
  readonly name: string;
  /** For the download link. */
  readonly download?: string;
}

const Viewer = createContext<(items: readonly Viewable[], index: number) => void>(() => {});

/** Opens pictures full screen, from anywhere under it. */
export function MediaViewer({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ items: readonly Viewable[]; index: number } | null>(null);
  const show = useCallback(
    (items: readonly Viewable[], index: number) => setOpen({ items, index }),
    [],
  );
  return (
    <Viewer.Provider value={show}>
      {children}
      {open && <Lightbox {...open} onClose={() => setOpen(null)} />}
    </Viewer.Provider>
  );
}

export const useViewer = () => useContext(Viewer);

function Lightbox({
  items,
  index: start,
  onClose,
}: {
  items: readonly Viewable[];
  index: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(start);
  const item = items[index];
  const many = items.length > 1;
  const go = useCallback(
    (d: number) => setIndex((i) => (i + d + items.length) % items.length),
    [items.length],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [go, onClose]);
  if (!item) return null;
  const button =
    'inline-flex size-10 items-center justify-center rounded-full bg-[#fff]/10 text-[#fff] outline-none transition-colors hover:bg-[#fff]/20 focus-visible:ring-2 focus-visible:ring-ring';
  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it (handled on window)
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="fixed inset-0 z-[100] flex animate-in flex-col bg-black/92 backdrop-blur-sm duration-150 fade-in"
      onClick={onClose}
    >
      <div className="flex h-14 shrink-0 items-center gap-3 px-4 text-sm text-[#fff]/80">
        <span className="min-w-0 flex-1 truncate" title={item.name}>
          {item.name}
          {many && (
            <span className="ms-2 text-[#fff]/50 tabular-nums">
              {index + 1} / {items.length}
            </span>
          )}
        </span>
        <a
          href={item.download ?? item.src}
          download={item.name}
          aria-label={`Download ${item.name}`}
          className={button}
          onClick={(e) => e.stopPropagation()}
        >
          <DownloadSimpleIcon className="size-5" />
        </a>
        <button type="button" aria-label="Close" className={button} onClick={onClose}>
          <XIcon className="size-5" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-6">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: clicking the picture just keeps it open */}
        <img
          src={item.src}
          alt={item.name}
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />
        {many && (
          <>
            <button
              type="button"
              aria-label="Previous picture"
              className={cn(button, 'absolute start-4 top-1/2 -translate-y-1/2')}
              onClick={(e) => {
                e.stopPropagation();
                go(-1);
              }}
            >
              <CaretLeftIcon className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Next picture"
              className={cn(button, 'absolute end-4 top-1/2 -translate-y-1/2')}
              onClick={(e) => {
                e.stopPropagation();
                go(1);
              }}
            >
              <CaretRightIcon className="size-5" />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

const fileIcon = (a: Pick<Attachment, 'mime' | 'name'>) =>
  a.mime === 'application/pdf'
    ? FilePdfIcon
    : a.mime.startsWith('text/') || /\.(md|csv|json|txt)$/i.test(a.name)
      ? FileTextIcon
      : /zip|compressed|tar/.test(a.mime)
        ? FileZipIcon
        : FileIcon;

/** A file as a row you can open: its kind, name and size. */
export function FileChip({ file }: { file: Attachment }) {
  const Icon = fileIcon(file);
  return (
    <a
      href={fileSrc(file.url)}
      target="_blank"
      rel="noreferrer"
      className="group flex w-72 max-w-full items-center gap-3 rounded-xl bg-bubble px-3 py-2.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/60 text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" title={file.name}>
          {file.name}
        </span>
        <span className="block text-xs text-muted-foreground">
          {file.mime === 'application/pdf'
            ? 'PDF'
            : (file.name.split('.').pop()?.toUpperCase() ?? 'File')}{' '}
          · {fileSize(file.size)}
        </span>
      </span>
      <DownloadSimpleIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
      />
    </a>
  );
}

/**
 * A message's pictures, recordings and files. One picture shows at its own shape; several
 * make a grid of squares. Pictures open full screen.
 */
export function Attachments({
  items,
  align = 'start',
}: {
  items: readonly Attachment[];
  align?: 'start' | 'end';
}) {
  const view = useViewer();
  const images = useMemo(() => items.filter((a) => mediaKind(a.mime) === 'image'), [items]);
  const others = items.filter((a) => mediaKind(a.mime) !== 'image');
  if (items.length === 0) return null;
  const viewables = images.map((a) => ({
    src: fileSrc(a.url),
    name: a.name,
    download: `${fileSrc(a.url)}&download`,
  }));
  return (
    <div className={cn('flex flex-col gap-2', align === 'end' ? 'items-end' : 'items-start')}>
      {images.length === 1 && images[0] ? (
        <button
          type="button"
          onClick={() => view(viewables, 0)}
          className="overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open ${images[0].name}`}
        >
          <img
            src={fileSrc(images[0].url)}
            alt={images[0].name}
            loading="lazy"
            className="block max-h-80 max-w-[min(100%,24rem)] bg-bubble object-contain"
          />
        </button>
      ) : images.length > 1 ? (
        <div
          className={cn(
            'grid gap-1.5',
            images.length === 2 || images.length === 4 ? 'grid-cols-2' : 'grid-cols-3',
          )}
        >
          {images.map((a, i) => (
            <button
              key={a.id}
              type="button"
              onClick={() => view(viewables, i)}
              aria-label={`Open ${a.name}`}
              className="overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={fileSrc(a.url)}
                alt={a.name}
                loading="lazy"
                className="block size-32 bg-bubble object-cover transition-transform duration-200 hover:scale-[1.03] sm:size-36"
              />
            </button>
          ))}
        </div>
      ) : null}
      {others.map((a) =>
        mediaKind(a.mime) === 'video' ? (
          // biome-ignore lint/a11y/useMediaCaption: the owner's or Friday's own recordings have no captions
          <video
            key={a.id}
            src={fileSrc(a.url)}
            controls
            preload="metadata"
            className="max-h-80 max-w-[min(100%,28rem)] rounded-2xl bg-black"
          />
        ) : mediaKind(a.mime) === 'audio' ? (
          <div key={a.id} className="flex w-80 max-w-full flex-col gap-1">
            <span className="truncate text-xs text-muted-foreground">{a.name}</span>
            {/* biome-ignore lint/a11y/useMediaCaption: voice notes and recordings have no captions */}
            <audio src={fileSrc(a.url)} controls preload="metadata" className="w-full" />
          </div>
        ) : (
          <FileChip key={a.id} file={a} />
        ),
      )}
    </div>
  );
}
