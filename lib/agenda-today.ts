type AgendaSlip = { id: string; isUrgent: boolean }
type AgendaTask = { dueDate: string | null; isDone: boolean }

export function agendaSection(slip: AgendaSlip, task: AgendaTask | undefined, today: string) {
  const date = task?.dueDate
  if (task?.isDone) return !date || date <= today ? "done" : null
  if (date && date < today) return "overdue"
  if (date === today) return "dueToday"
  return slip.isUrgent ? "urgent" : null
}

export function groupAgendaToday<T extends AgendaSlip>(slips: readonly T[], tasks: Record<string, AgendaTask>, today: string) {
  const groups = { overdue: [] as T[], dueToday: [] as T[], urgent: [] as T[], done: [] as T[] }
  for (const slip of slips) {
    const section = agendaSection(slip, tasks[slip.id], today)
    if (section) groups[section].push(slip)
  }
  return groups
}
