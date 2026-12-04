type FooterSocialLinksProps = {
  facebookUrl: string;
  youtubeUrl: string;
};

export function FooterSocialLinks({
  facebookUrl,
  youtubeUrl,
}: FooterSocialLinksProps) {
  const links = [
    { label: "StayMaint on Facebook", service: "Facebook", href: facebookUrl },
    { label: "StayMaint on YouTube", service: "YouTube", href: youtubeUrl },
  ];

  return (
    <nav aria-label="Social media" className="mt-5 flex items-center gap-3">
      {links.map(({ label, service, href }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${label} (opens in a new tab)`}
          title={label}
          className="inline-flex size-11 items-center justify-center rounded-full border border-slate-700 text-slate-300 transition-colors hover:border-white hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true" focusable="false">
            {service === "Facebook" ? (
              <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047v-2.66c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97H15.83c-1.491 0-1.956.931-1.956 1.887v2.264h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z" />
            ) : (
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.546 12 3.546 12 3.546s-7.505 0-9.377.504A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.121 2.136C4.495 20.454 12 20.454 12 20.454s7.505 0 9.376-.504a3.016 3.016 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814ZM9.546 15.568V8.432L15.818 12l-6.272 3.568Z" />
            )}
          </svg>
        </a>
      ))}
    </nav>
  );
}
