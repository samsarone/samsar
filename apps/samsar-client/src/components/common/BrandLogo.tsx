import { useMediaQuery } from 'react-responsive';
import { useLocation } from 'react-router-dom';
import { useLocalization } from '../../contexts/LocalizationContext.jsx';
import { getWorkspacePageLabel } from '../../utils/workspacePageLabel.js';

type BrandLogoProps = {
  onClick?: () => void;
};

export default function BrandLogo({ onClick }: BrandLogoProps) {
  const { tx } = useLocalization();
  const location = useLocation();
  const isMobile = useMediaQuery({ maxWidth: 767 });
  const label = tx(getWorkspacePageLabel(location, isMobile));

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-11 w-fit min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-[#cbd6e6] bg-linear-to-r from-[#d9e2f0] via-[#cfd9eb] to-[#e6ecf7] px-2 transition duration-200 motion-safe:hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus dark:border-white/[0.08] dark:bg-none dark:bg-white/[0.035] dark:shadow-[0_8px_24px_rgba(0,0,0,0.3)] dark:hover:border-[#ff4655]/40 dark:hover:bg-white/[0.055] dark:hover:shadow-[0_12px_30px_rgba(255,70,85,0.14)]"
      aria-label={`Samsar ${label}`}
    >
      <img src="/images/samsar-3d.webp" alt="" width={36} height={36} className="size-7 shrink-0 sm:size-9" />
      <span className="line-clamp-2 min-w-0 break-words text-start text-caption leading-tight font-black uppercase tracking-[0.18em] text-[#ff6b3b] sm:text-[12px] dark:text-[#ff7f8a]">
        {label}
      </span>
    </button>
  );
}
