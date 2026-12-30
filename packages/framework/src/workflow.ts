type Step<C> = {
  name: string
  run(context: C): Promise<void>
  /** Reverses `run`. Called only if `run` finished and a later step failed. */
  undo?(context: C): Promise<void>
}

/**
 * Runs steps in order. When one fails, the finished steps are undone, last first, and
 * the original error is thrown. Use it where a single database transaction cannot cover
 * the work, such as a payment gateway call between two database changes.
 */
export async function runWorkflow<C>(name: string, context: C, steps: Step<C>[]): Promise<C> {
  const finished: Step<C>[] = []
  try {
    for (const step of steps) {
      await step.run(context)
      finished.push(step)
    }
    return context
  } catch (error) {
    for (const step of finished.reverse()) {
      try {
        await step.undo?.(context)
      } catch (undoError) {
        // Keep going: one failed undo must not stop the others.
        console.error(`Workflow ${name}: could not undo "${step.name}"`, undoError)
      }
    }
    throw error
  }
}
