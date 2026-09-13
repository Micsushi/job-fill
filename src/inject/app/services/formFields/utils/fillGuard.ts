type FillTarget = { element: HTMLElement; editRevision: number; currentValue: () => any }

export const captureFillGuard = (field: FillTarget) => {
  const revision = field.editRevision
  const before = JSON.stringify(field.currentValue())
  let firstMutation = true
  const check = () => {
    if (!field.element.isConnected || field.editRevision !== revision ||
        (firstMutation && JSON.stringify(field.currentValue()) !== before)) {
      const error = new Error('Fill cancelled because the field changed. Your edit was kept.')
      error.name = 'FillCancelledError'
      throw error
    }
    firstMutation = false
  }
  return {
    check,
    async wait<T>(operation: Promise<T>): Promise<T> {
      const value = await operation
      check()
      return value
    },
  }
}
