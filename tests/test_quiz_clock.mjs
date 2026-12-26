import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../assets/platforma.js", import.meta.url), "utf8");
const start = source.indexOf("const QUIZ_LIMIT_MS");
const end = source.indexOf("function nextQuizWord", start);
assert.ok(start >= 0 && end > start);

function quiz(difficulty, bonus = 0) {
  let now = 0, nextId = 0;
  const timers = new Map(), answers = [], reviews = [], count = {firstChild:{data:""}}, fill = {style:{}};
  const clock = {
    dataset:{}, isConnected:true,
    querySelector:s => s === "[data-quiz-seconds]" ? count : fill
  };
  const root = {querySelector:() => clock};
  const question = {id:"word", difficulty};
  const sandbox = {
    document:{addEventListener(){}},
    performance:{now:() => now},
    setTimeout(fn, ms) { timers.set(++nextId,{fn, at:now+ms}); return nextId; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) { timers.set(++nextId,{fn, at:now+10}); return nextId; },
    cancelAnimationFrame(id) { timers.delete(id); },
    ui:{practiceMode:"quiz",quizCurrent:question,quizOptions:[question,{id:"wrong"}],
      quizFeedback:null,quizStreak:0,quizBest:0,quizMistakes:0,quizSkips:0},
    state:{activeTab:"practice"}, motionPreference:{matches:true},
    wordDifficulty:w => w.difficulty, markPracticeAnswer:(w, ok) => answers.push([w.id,ok]),
    playAnswerCue(){}, renderQuizUpdate(){}, stopQuizReview(){}, beginQuizReview(q, result, pronounce){ reviews.push({id:q.id,pronounce}); }
  };
  const exports = vm.runInNewContext(source.slice(start,end) + `
    ({start(root, bonus) {
      quizRoundLimit = QUIZ_LIMIT_MS + bonus;
      quizTimeBank = bonus;
      quizStartPending = true;
      syncQuizClock(root);
    }, bank:()=>quizTimeBank, finishQuizRound, syncQuizClock, quizTimeAdjustment})`, sandbox);
  exports.start(root,bonus);
  const advance = (ms, runTimers = true) => {
    const target = now+ms;
    while (runTimers && timers.size) {
      const [id,{fn,at}] = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
      if (at > target) break;
      timers.delete(id);
      now=at;
      fn();
    }
    now=target;
  };
  return {...exports, advance, answers, reviews, count, root, ...sandbox};
}

test("5 seconds elapse once and expiry reveals a single failed attempt", () => {
  const q = quiz("qiyin");
  assert.equal(q.count.firstChild.data,"5.00");
  q.advance(10);
  assert.equal(q.count.firstChild.data,"4.99");
  q.advance(4989);
  assert.equal(q.count.firstChild.data,"0.01");
  assert.equal(q.ui.quizFeedback,null);
  q.advance(1);
  assert.equal(q.ui.quizFeedback.text.startsWith("Vaqt tugadi."),true);
  assert.equal(q.ui.quizFeedback.picked,null);
  assert.equal(q.count.firstChild.data,"0.00");
  q.finishQuizRound("word");
  assert.deepEqual(q.answers,[["word",false]]);
  assert.deepEqual(q.reviews,[{id:"word",pronounce:false}]);
});

test("a late click cannot earn credit when the browser delays its timer callback", () => {
  const q = quiz("oson");
  q.advance(5100,false);
  q.finishQuizRound("word");
  assert.equal(q.ui.quizFeedback.ok,false);
  assert.equal(q.ui.quizFeedback.bonus,0);
  assert.equal(q.ui.quizBest,0);
});

test("correct answers award the word's bonus and retain the best streak on a miss", () => {
  for (const [level,bonus] of [["oson",500],["o'rta",750],["qiyin",1000]]) {
    const q = quiz(level);
    q.ui.quizStreak=2;
    q.ui.quizBest=2;
    q.advance(4999);
    q.finishQuizRound("word");
    assert.equal(q.ui.quizFeedback.bonus,bonus);
    assert.deepEqual(q.reviews,[{id:"word",pronounce:true}]);
    assert.equal(q.ui.quizBest,3);
    q.ui.quizFeedback=null;
    q.start(q.root,bonus);
    assert.equal(q.count.firstChild.data,((5000+bonus)/1000).toFixed(2));
    q.advance(5000+bonus-1);
    assert.equal(q.ui.quizFeedback,null);
    q.finishQuizRound("wrong");
    assert.equal(q.ui.quizFeedback.bonus,0);
    assert.equal(q.ui.quizStreak,0);
    assert.equal(q.ui.quizBest,3);
  }
});

test("switching out of quiz cancels the active countdown without recording a miss", () => {
  const q = quiz("oson");
  q.ui.practiceMode="flashcards";
  q.syncQuizClock(q.root);
  q.advance(6000);
  assert.deepEqual(q.answers,[]);
});

test("bonuses and penalties accumulate in one signed time bank", () => {
  const q = quiz("oson");
  function answer(pick, difficulty, expected) {
    q.ui.quizCurrent.difficulty=difficulty;
    q.finishQuizRound(pick);
    assert.equal(q.bank(),expected);
    q.ui.quizFeedback=null;
    q.start(q.root,q.bank());
  }
  answer("word","oson",500);
  answer("word","qiyin",1500);
  assert.equal(q.count.firstChild.data,"6.50");
  answer("word","oson",2000);
  answer("wrong","oson",1400);
  q.advance(6400);
  assert.equal(q.ui.quizFeedback.penalty,1000);
  assert.equal(q.bank(),400);
  const empty=quiz("oson");
  empty.finishQuizRound("wrong");
  assert.equal(empty.bank(),-500);
  empty.ui.quizFeedback=null;
  empty.start(empty.root,empty.bank());
  assert.equal(empty.count.firstChild.data,"4.50");
});

test("misses and skips have separate three-strike limits", () => {
  const q=quiz("oson");
  const next=()=>{q.ui.quizFeedback=null;q.start(q.root,q.bank());};
  q.finishQuizRound("wrong");
  assert.equal(q.ui.quizFeedback.penalty,500);
  next();
  q.advance(4500);
  assert.deepEqual([q.ui.quizMistakes,q.ui.quizSkips],[1,1]);
  assert.equal(q.ui.quizFeedback.gameOver,false);
  assert.equal(q.ui.quizFeedback.penalty,500);
  next();
  q.advance(4000);
  assert.deepEqual([q.ui.quizMistakes,q.ui.quizSkips],[1,2]);
  next();
  q.finishQuizRound("wrong");
  assert.equal(q.ui.quizFeedback.penalty,250);
  assert.deepEqual([q.ui.quizMistakes,q.ui.quizSkips],[2,2]);
  assert.equal(q.ui.quizFeedback.gameOver,false);
  next();
  q.advance(3250);
  assert.equal(q.ui.quizFeedback.gameOver,true);
  assert.equal(q.ui.quizFeedback.reason,"skip");
  assert.match(q.ui.quizFeedback.text,/Vaqting tugadi/);

  const wrong=quiz("oson");
  for(let n=0;n<3;n++){
    wrong.ui.quizFeedback=null;
    wrong.start(wrong.root,wrong.bank());
    wrong.finishQuizRound("wrong");
  }
  assert.equal(wrong.ui.quizFeedback.reason,"wrong");
  assert.equal(wrong.ui.quizFeedback.gameOver,true);
  assert.equal(wrong.ui.quizSkips,0);
});

test("timer threshold bands use the allotted time before applying the adjustment", () => {
  const q=quiz("qiyin");
  for (const [limit,bonus,penalty] of [
    [4999,1000,250],[5000,1000,500],[6999,1000,500],[7000,800,600],
    [9999,800,600],[10000,500,750],[14999,500,750],[15000,300,1000],
    [20000,300,1000]
  ]) {
    assert.equal(q.quizTimeAdjustment(limit,1000,0).bonus,bonus);
    assert.equal(q.quizTimeAdjustment(limit,0,500).penalty,penalty);
    assert.equal(q.quizTimeAdjustment(limit,0,1000).penalty,penalty*2);
  }
  assert.equal(q.quizTimeAdjustment(15000,750,0).bonus,225);
});

test("penalties stop at 2 seconds; countdown still reaches zero and misses count", () => {
  const q=quiz("oson");
  q.start(q.root,-2850);
  q.finishQuizRound("wrong");
  assert.equal(q.ui.quizFeedback.penalty,150);
  assert.equal(q.bank(),-3000);
  q.ui.quizFeedback=null;
  q.start(q.root,q.bank());
  assert.equal(q.count.firstChild.data,"2.00");
  q.advance(1999);
  assert.equal(q.ui.quizFeedback,null);
  q.advance(1);
  assert.equal(q.count.firstChild.data,"0.00");
  assert.equal(q.ui.quizFeedback.penalty,0);
  assert.equal(q.ui.quizSkips,1);
  assert.equal(q.bank(),-3000);
  q.ui.quizFeedback=null;
  q.start(q.root,q.bank());
  q.finishQuizRound("word");
  assert.equal(q.bank(),-2500);
});
