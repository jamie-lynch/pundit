import type { ReactNode } from 'react'

const paths: Record<string, ReactNode> = {
  select: <path d="M6 3l13 9-6 1.2L10 19z" fill="currentColor" stroke="none" />,
  arrow: <path d="M4 20 18 6M9.5 5H19v9.5" />,
  freeArrow: <path d="M3 19c3-9 7 1 10-5 1.6-3.2 2.4-6 6-8M13.5 5H20v6.5" />,
  line: <path d="M4 20 20 4" />,
  curve: <><path d="M4 18C7 6 14 20 20 6" /><circle cx="4" cy="18" r="1.6" fill="currentColor" /><circle cx="20" cy="6" r="1.6" fill="currentColor" /></>,
  pen: <path d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4" />,
  area: <path d="M5 8l9-4 6 8-5 8-10-3z" fill="currentColor" fillOpacity=".3" />,
  circle: <><ellipse cx="12" cy="13" rx="9.5" ry="6" /><circle cx="12" cy="13" r="1.5" fill="currentColor" stroke="none" /></>,
  distance: <path d="M3 12h18M3 7v10M21 7v10" />,
  offside: <><path d="M9 3v18" /><path d="M9 3h9v18H9" fill="currentColor" fillOpacity=".3" stroke="none" /></>,
  spot: <><path d="M10 2h4l3.5 16h-11z" fill="currentColor" fillOpacity=".35" stroke="none" /><ellipse cx="12" cy="18" rx="7" ry="3" /></>,
  ring: <ellipse cx="12" cy="13" rx="9" ry="4.5" />,
  link: <><ellipse cx="6" cy="16" rx="3.6" ry="2.2" /><ellipse cx="18" cy="8" rx="3.6" ry="2.2" /><path d="M9 14.2l6-4.2" /></>,
  trail: <><path d="M4 20c1-6 6-3 8-7" strokeDasharray="3 3" /><circle cx="15" cy="8" r="4" fill="currentColor" stroke="none" /></>,
  text: <path d="M5 6V4h14v2M12 4v16M9 20h6" />,
  undo: <path d="M8 5 4 9l4 4M4 9h9a6 6 0 0 1 0 12h-3" />,
  redo: <path d="M16 5l4 4-4 4M20 9h-9a6 6 0 0 0 0 12h3" />,
  clear: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  play: <path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none" />,
  pause: <path d="M7 4h3.6v16H7zM13.4 4H17v16h-3.6z" fill="currentColor" stroke="none" />,
  back: <><path d="M16 5l-8 7 8 7z" fill="currentColor" stroke="none" /><path d="M5.5 5v14" /></>,
  forward: <><path d="M8 5l8 7-8 7z" fill="currentColor" stroke="none" /><path d="M18.5 5v14" /></>,
  screen: <path d="M3 5h18v11H3zM9 20h6M12 16v4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  left: <path d="M14 6l-6 6 6 6" />,
  right: <path d="M10 6l6 6-6 6" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.4 9.6a2.7 2.7 0 1 1 4 2.4c-.9.5-1.4 1-1.4 2" /><path d="M12 16.4v.6" /></>,
  check: <path d="M5 13l4.5 4.5L19 7" />,
}
export function Icon({ name }: { name: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}
