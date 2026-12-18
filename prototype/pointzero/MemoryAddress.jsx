// prototype/pointzero/MemoryAddress.jsx — keeps the in-memory address readable by the
// app (window.__pzPath) when the page cannot change its own address. Renders before the app.
import { useLocation } from 'react-router-dom'
import { setMemoryAddress } from './routing.js'

export default function MemoryAddress() {
  setMemoryAddress(useLocation())
  return null
}
