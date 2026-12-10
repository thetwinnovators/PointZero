// src/pointzero/views/client/StatusChip.jsx — a hypothesis's evidence status as
// the chip that opens its menu: on the register's cards, the discovery entries
// and Open assumptions. The same ChipMenu as a fact's source picker (user,
// 2026-12-10: "Can we merge these components?"). Only you change a status.

import ChipMenu from '../components/ChipMenu.jsx'
import { STATUS } from '../../core/hypotheses.js'
import { STATUS_MENU, statusTint } from './statusMenu.jsx'

export default function StatusChip({ pzId, menuPzId, itemPzId, entityId, status, onStatus, title = 'Change its evidence status.', align = 'start' }) {
  const value = STATUS[status] ? status : 'assumed'
  return (
    <ChipMenu menuPzId={menuPzId} pzId={pzId} itemPzId={itemPzId} entityId={entityId}
      menuLabel="Evidence status" chipLabel="Evidence status" title={title}
      options={STATUS_MENU} value={value} text={STATUS[value].label}
      tint={statusTint(value)} align={align} onChange={onStatus} />
  )
}
