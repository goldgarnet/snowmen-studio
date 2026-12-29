type ToolbarIconName = 'play' | 'undo' | 'redo' | 'reset' | 'export' | 'import' | 'save';

export default function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  const svgProps = { className: 'studio-toolbar-icon', viewBox: '0 0 24 24', 'aria-hidden': true };
  switch (name) {
    case 'play': return <svg {...svgProps}><path d="m9 5 10 7-10 7Z" fill="currentColor" stroke="none" /></svg>;
    case 'undo': return <svg {...svgProps}><path d="M9 7 4 12l5 5M5 12h8a6 6 0 0 1 6 6" /></svg>;
    case 'redo': return <svg {...svgProps}><path d="m15 7 5 5-5 5m4-5h-8a6 6 0 0 0-6 6" /></svg>;
    case 'reset': return <svg {...svgProps}><path d="M5 7h14M10 11v6m4-6v6M9 7l1-3h4l1 3M7 7l1 14h8l1-14" /></svg>;
    case 'export': return <svg {...svgProps}><path d="M12 15V3m0 0L8 7m4-4 4 4M5 13v7h14v-7" /></svg>;
    case 'import': return <svg {...svgProps}><path d="M12 3v12m0 0-4-4m4 4 4-4M5 13v7h14v-7" /></svg>;
    case 'save': return <svg {...svgProps}><path d="M5 3h11l3 3v15H5V3Zm3 0v6h8V3m-7 12h6" /></svg>;
  }
}
