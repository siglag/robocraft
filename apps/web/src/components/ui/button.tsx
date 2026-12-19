import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-[13px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-(--ease-out) outline-none select-none active:not-aria-[haspopup]:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-ink text-white hover:bg-ink/85',
        outline:
          'border-hairline bg-white text-ink shadow-raised hover:bg-raised aria-expanded:bg-raised',
        secondary: 'bg-raised text-ink shadow-raised hover:bg-white aria-expanded:bg-white',
        ghost:
          'text-ink-2 hover:bg-well hover:text-ink aria-expanded:bg-well aria-expanded:text-ink',
        destructive: 'bg-down-bg text-down hover:bg-down-bg/70',
        success: 'bg-teal text-on-signal hover:bg-teal/90',
        link: 'text-ink underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 gap-2 px-5',
        xs: "h-7 gap-1 px-3 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-9 gap-1.5 px-4 [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-11 gap-2 px-6 text-sm',
        icon: 'size-10',
        'icon-xs': "size-7 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': "size-9 [&_svg:not([class*='size-'])]:size-3.5",
        'icon-lg': 'size-12',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
