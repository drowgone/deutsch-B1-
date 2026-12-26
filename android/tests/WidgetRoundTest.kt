package uz.deutschb1.mobile

import java.time.LocalDate

// kotlinc android/src/main/java/{WidgetRound,WidgetPresentation}.kt android/tests/WidgetRoundTest.kt -include-runtime -d /tmp/round.jar && java -jar /tmp/round.jar
fun main() {
    val date = LocalDate.of(2026,12,4)
    val a = Entry("1","Haus","uy","das","A1.2","oson","")
    val b = Entry("2","grüßen","salomlashmoq","","B1","qiyin","2026-12-05")
    val words = listOf(a,b)
    check(eligible(words,"daily","A1","oson",date) == listOf(a))
    check(eligible(words,"articles","","",date) == listOf(a))
    check(eligible(words,"srs","","",date) == listOf(a))
    check(eligible(words,"srs","","",date.plusDays(1)) == words)
    check(pick(emptyList(),"",date,false) == null)
    check(pick(words.reversed(),a.id,date,false) == a)
    check(pick(words,a.id,date.plusDays(1),true) == b)
    check(pick(words,b.id,date,true) == a)
    check(round("daily",a,words).question == "das Haus")
    for (mode in listOf("flashcards","srs")) check(round(mode,a,words).solution == "uy")
    check(round("flashcards",a,words,reverseCard=true).question == "uy")
    check(round("flashcards",a,words,reverseCard=true).solution == "das Haus")
    check(round("articles",a,words).clue == "uy")
    check(round("spell",b,words).clue == "salomlashmoq")
    val narrowed = visibleChoices(round("articles", a, words),2)
    check(narrowed.size == 2 && narrowed.contains("das"))
    check(WidgetScore().answer(true).answer(false) == WidgetScore(1,2))
    check(WidgetDesign.entries.map { it.dayAccent }.distinct().size == 8)
    check(WidgetDesign.entries.map { it.nightAccent }.distinct().size == 8)
    for (mode in listOf("match","quiz","articles","spell")) {
        val r = round(mode,a,words)
        check(r.options.size >= 2 && r.options.count { it == r.answer } == 1)
        check(r == round(mode,a,words))
    }
    check(round("quiz",a,listOf(a,a.copy(uz="bino"))).options.isEmpty())
    val sentence = b.copy(de="Heute lerne ich Deutsch.")
    val r = round("builder",sentence,listOf(sentence))
    check(r.question.replace("___",r.answer) == sentence.de)
    check(r.clue == sentence.uz)
}
