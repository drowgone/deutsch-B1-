package uz.deutschb1.mobile

import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/** Coalesce catalog changes without losing arrivals during an active transfer. */
internal class VideoTransferQueue(private val executor: Executor, private val pass: () -> Unit) {
    private val pending = AtomicBoolean()
    private val running = AtomicBoolean()

    fun request() {
        pending.set(true)
        enqueue()
    }

    private fun enqueue() {
        if(!running.compareAndSet(false,true))return
        executor.execute {
            try {
                while(pending.getAndSet(false))pass()
            } finally {
                running.set(false)
                if(pending.get())enqueue()
            }
        }
    }
}
