package uz.deutschb1.mobile

import java.util.concurrent.Executor

fun main() {
    val jobs = ArrayDeque<Runnable>()
    var passes = 0
    lateinit var transfer: VideoTransferQueue
    transfer = VideoTransferQueue(Executor { jobs.addLast(it) }) {
        passes++
        if (passes == 1) repeat(3) { transfer.request() }
    }

    repeat(6) { transfer.request() }
    check(jobs.size == 1)
    jobs.removeFirst().run()
    check(passes == 2 && jobs.isEmpty())
    transfer.request()
    jobs.removeFirst().run()
    check(passes == 3 && jobs.isEmpty())
}
