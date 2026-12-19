import { CameraIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Row, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { MemberAvatar, meQuery, useMe } from '../../_app';

export const Route = createFileRoute('/_app/settings/profile')({ component: Profile });

function Profile() {
  const me = useMe().data;
  if (!me) return null;
  return (
    <>
      <Section title="Profile picture" description="Shown in the top bar and on what you decide.">
        <Picture />
      </Section>
      <Section
        title="Your name"
        description="How Friday addresses you, and how your team sees you."
      >
        <Name initial={me.member.displayName} />
      </Section>
      <Section title="Account">
        <Row title="Business" description={me.tenant.name} />
        <Row title="Role" description={<span className="capitalize">{me.member.role}</span>} />
      </Section>
    </>
  );
}

function useSaveProfile(done: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (me) => {
      queryClient.setQueryData(meQuery.queryKey, me);
      toast.success(done);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save.'),
  });
}

function Picture() {
  const me = useMe().data;
  const input = useRef<HTMLInputElement>(null);
  const save = useSaveProfile('Picture saved.');
  const remove = useSaveProfile('Picture removed.');
  if (!me) return null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      save.mutate({ avatar: await shrink(file) });
    } catch {
      toast.error('That file is not an image Friday can read.');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-5 py-3.5">
      <button
        type="button"
        onClick={() => input.current?.click()}
        aria-label="Choose a picture"
        className="group relative rounded-full transition-transform duration-150 active:scale-[0.97]"
      >
        <MemberAvatar member={me.member} className="size-20 text-xl shadow-raised" />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-[#000]/45 text-[#fff] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
          <CameraIcon className="size-6" />
        </span>
      </button>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => input.current?.click()}
            disabled={save.isPending}
          >
            <CameraIcon />
            {save.isPending ? 'Saving…' : me.member.avatar ? 'Change picture' : 'Upload a picture'}
          </Button>
          {me.member.avatar && (
            <Button
              variant="ghost"
              onClick={() => remove.mutate({ avatar: null })}
              disabled={remove.isPending}
            >
              <TrashIcon />
              Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-ink-2">JPG, PNG or WebP. Friday crops it to a square.</p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Center-crops to a square and shrinks to 256px WebP, so the picture is a few kilobytes. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close();
  const webp = canvas.toDataURL('image/webp', 0.85);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}

function Name({ initial }: { initial: string }) {
  const [name, setName] = useState(initial);
  const save = useSaveProfile('Name saved.');
  const changed = name.trim() !== initial && name.trim().length > 0;
  return (
    <form
      className="flex flex-wrap items-center gap-2 py-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) save.mutate({ displayName: name.trim() });
      }}
    >
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        aria-label="Your name"
        className="max-w-xs"
      />
      <Button type="submit" disabled={!changed || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save'}
      </Button>
    </form>
  );
}
