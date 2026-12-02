import { cn } from '../lib/utils';

interface RetrievaBrandProps {
  compact?: boolean;
  size?: 'sm' | 'lg';
  className?: string;
}

export function RetrievaBrand({ compact = false, size = 'sm', className }: RetrievaBrandProps) {
  const isLg = size === 'lg';

  return (
    <div className={cn('inline-flex items-center gap-2 select-none', className)}>
      {/* Boundary-free animated logo: center R with 4 red rings moving along an elliptical path */}
      <svg
        viewBox="0 0 48 48"
        aria-label="Retrieva Logo"
        className={cn('shrink-0 overflow-visible', isLg ? 'h-10 w-10' : 'h-7 w-7')}
      >
        {/* Center R */}
        <text
          x="24"
          y="29"
          textAnchor="middle"
          className="fill-foreground font-sans text-[14px] font-bold"
        >
          R
        </text>

        {/* Elliptical squash wrapper so circular rotation traces an ellipse */}
        <g transform="translate(24 24) scale(1.18 0.78) translate(-24 -24)">
          <g className="animate-orbit-ellipse">
            {/* Top, Right, Bottom, Left red rings */}
            <circle cx="24" cy="6" r="4.2" fill="none" stroke="#f43f5e" strokeWidth="2.6" />
            <circle cx="42" cy="24" r="4.2" fill="none" stroke="#f43f5e" strokeWidth="2.6" />
            <circle cx="24" cy="42" r="4.2" fill="none" stroke="#f43f5e" strokeWidth="2.6" />
            <circle cx="6" cy="24" r="4.2" fill="none" stroke="#f43f5e" strokeWidth="2.6" />
          </g>
        </g>
      </svg>

      {!compact && (
        <span
          className={cn(
            'font-bold tracking-tight text-[#2b4c6f] dark:text-[#8eaec9]',
            isLg ? 'text-2xl' : 'text-base'
          )}
        >
          Retrieva
        </span>
      )}
    </div>
  );
}
