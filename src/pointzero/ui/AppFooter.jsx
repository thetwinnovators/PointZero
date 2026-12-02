// src/pointzero/ui/AppFooter.jsx — the footer at the bottom of every page
// (user, 2026-12-02). No links: every place is already one step away in the
// header, and the app has no duplicate links to one place. It says where the
// work lives and which app guide is loaded. Not on the print pages.

import { useLocation } from 'react-router-dom'
import { LogoMark } from '../design/components/Logo.jsx'
import { version } from '../manifest/index.js'

export default function AppFooter() {
  const { pathname } = useLocation()
  if (pathname.includes('/print/')) return null
  return (
    <footer className="border-t border-line bg-page print:hidden">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-5 text-caption font-normal text-ink">
        <span className="inline-flex items-center gap-2">
          <LogoMark size={16} />
          <span className="font-medium">PointZero</span>
          <span>Your projects and settings stay on this computer.</span>
        </span>
        <span>
          App guide <span className="font-mono">{version}</span>
        </span>
      </div>
    </footer>
  )
}
