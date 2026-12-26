/**
 * Every word a player can see, in Traditional Chinese (Taiwan).
 *
 * This file is the source: `Messages` is its shape, so a second language is a
 * second file of the same shape, and the type checker lists what is missing.
 *
 * Wording rule: someone who has never seen the game should understand each
 * line at a glance. No mythology, no simulation jargon, no internal names. A
 * short label that cannot say enough by itself gets an entry in `help`, which
 * the screen shows when the label is tapped.
 */
import type { BoonId, DifficultyId, GoalId, OmenId, PowerId } from "../../sim/challenge";
import type { ReproductionMode } from "../../sim/world";
import type { SpeciesKind } from "../../sim/types";

const kinds: Record<SpeciesKind, string> = { herbivore: "草食", carnivore: "肉食" };

const powers: Record<PowerId, { name: string; hint: string }> = {
    rain: { name: "下雨", hint: "圈內長出青草，也能滅火" },
    sanctuary: { name: "保護圈", hint: "肉食進不來，圈內不怕火、病和冷" },
    offering: { name: "丟肉", hint: "餵飽附近的肉食" },
    lightning: { name: "閃電", hint: "圈內的動物全部倒下，草食肉食都會" },
};

/** What the coming season brings: what happens, then what to do about it. */
const omens: Record<OmenId, { name: string; desc: string; tip: string }> = {
    calm: { name: "平安無事", desc: "這一季沒有災害", tip: "先看看牠們都聚在哪裡" },
    drought: { name: "乾旱", desc: "草幾乎長不出來", tip: "把法力留給下雨" },
    plague: { name: "傳染病", desc: "草食擠在一起會生病倒下", tip: "用保護圈罩住最擠的那一群" },
    wildfire: { name: "野火", desc: "火會越燒越大，燒掉草和動物", tip: "對著火下雨就能滅火" },
    cold: { name: "寒流", desc: "所有動物的體力掉得比較快", tip: "幫草食下雨長草，幫肉食丟肉" },
    invasion: { name: "肉食入侵", desc: "一群餓肚子的肉食從外面跑進來", tip: "用閃電打牠們，或用保護圈護住草食" },
    bounty: { name: "草長太快", desc: "草變多，草食也會跟著暴增", tip: "別讓草食太多，不然之後草會被吃光" },
};

const goals: Record<GoalId, (target: number) => string> = {
    herdAtLeast: (target) => `草食養到 ${target} 隻以上`,
    herdAtMost: (target) => `草食控制在 ${target} 隻以內`,
    huntersAtLeast: (target) => `肉食養到 ${target} 隻以上`,
    huntersAtMost: (target) => `肉食控制在 ${target} 隻以內`,
    grassAtLeast: (target) => `地上留 ${target} 叢草以上`,
    manaAtLeast: (target) => `存下 ${target} 點以上法力`,
    balanceAtLeast: (target) => `${target}% 的時間都在綠色範圍`,
};

const boons: Record<BoonId, { name: string; desc: string }> = {
    heavyRain: { name: "雨下得更大", desc: "每次下雨多長 8 叢草" },
    longSanctuary: { name: "保護圈更久", desc: "保護圈多撐 60% 的時間" },
    feast: { name: "肉丟得更多", desc: "每次丟肉多 2 塊" },
    thriftyBolt: { name: "閃電更便宜", desc: "閃電只要 2 點法力" },
    wellspring: { name: "法力恢復更快", desc: "恢復速度快 25%" },
    vessel: { name: "能存更多法力", desc: "上限多 4 點，而且現在就補滿" },
    fertile: { name: "草長得更快", desc: "從現在起快 20%" },
    newHerd: { name: "來一群草食", desc: "馬上多 14 隻" },
    newPack: { name: "來一群肉食", desc: "馬上多 4 隻" },
    thickCoat: { name: "草食更耐餓", desc: "體力消耗少 25%" },
    leanHunter: { name: "肉食更耐餓", desc: "體力消耗少 20%" },
    sageHerbivore: { name: "草食變聰明", desc: "最會找草的那隻，教會所有同伴" },
    sageCarnivore: { name: "肉食變聰明", desc: "最會打獵的那隻，教會所有同伴" },
};

const scenes: Record<DifficultyId, { name: string; level: string; asks: string }> = {
    grassland: { name: "草原", level: "簡單", asks: "讓兩種動物不要太多也不要太少" },
    ice: { name: "冰河", level: "普通", asks: "每季有暴風雪，先用保護圈罩住草食" },
    desert: { name: "沙漠", level: "困難", asks: "只有下過雨的地方長草，還要一直換地方" },
};

const deaths: Record<string, string> = {
    starvation: "餓死",
    "old age": "老死",
    preyed: "被吃掉",
    lightning: "被閃電打到",
    plague: "病死",
    wildfire: "被火燒死",
    blizzard: "凍死",
};

const reproduction: Record<ReproductionMode, { label: string; desc: string }> = {
    asexual: { label: "自己就能生", desc: "體力夠了就會生寶寶" },
    sexual: { label: "要找伴侶", desc: "附近要有伴侶才能生，找不到就不會生" },
};

export const zhHant = {
    /** The `lang` attribute, so a browser picks the right fonts and voice. */
    code: "zh-Hant",
    /** The language's own name, for a language menu. */
    languageName: "繁體中文",
    title: "演化觀察者",
    language: "語言",
    kinds,
    deaths,
    close: "關閉",

    challenge: {
        powers,
        omens,
        goals,
        boons,
        scenes,
        season: (number: number, total: number, name: string) => `第 ${number}/${total} 季・${name}`,
        /** The plant cycle starts by dying back, so the first is autumn. */
        seasonNames: ["秋天", "冬天", "春天", "夏天"],
        goalLabel: "任務：",
        manaName: "法力",
        mana: (now: number, most: number, boosted: boolean) => `法力 ${now} / ${most}${boosted ? "・恢復加快中" : ""}`,
        buttons: { sound: "音效", speed: "切換速度", pause: "暫停或繼續", menu: "選單" },

        menu: {
            heading: "你是老天爺",
            intro: "讓<em>草食動物</em>和<strong>肉食動物</strong>都活過 8 季。有一種死光就輸了。",
            how: [
                { label: "用法力：", text: "選下面一種，再點地圖上的位置" },
                { label: "顧數量：", text: "兩種都在綠色範圍，法力恢復比較快" },
                { label: "每季結束：", text: "看下一季會發生什麼，選一個強化" },
            ],
            best: (stars: string, score: number) => `最佳 ${stars} ${score} 分`,
            notYet: "還沒過關",
            start: "開始",
            exit: "不玩了，只看動物",
        },

        /** Opened during a game, which waits meanwhile. */
        options: {
            heading: "先停一下",
            resume: "繼續玩",
            quit: "放棄這局，換場景",
            helpHeading: "這些是什麼",
        },

        pick: {
            heading: (season: number) => `第 ${season} 季過關！`,
            goalMet: (mana: number) => `✓ 任務完成，法力 +${mana}`,
            goalMissed: "✗ 任務沒完成",
            balance: (percent: number) => `在綠色範圍的時間 ${percent}%`,
            score: (points: number) => `+${points} 分`,
            next: (season: number, name: string) => `第 ${season} 季・${name}會遇到`,
            omen: (name: string, desc: string, tip: string) => `<b>${name}</b>：${desc}。${tip}。`,
            choose: "選一個強化",
        },

        result: {
            won: "過關了！",
            lost: (kind: string) => `${kind}死光了`,
            survivors: (herbivores: number, carnivores: number) =>
                `草食 ${herbivores} 隻、肉食 ${carnivores} 隻活了下來。`,
            why: (season: number, kind: string, causes: string) => `你撐到第 ${season} 季。${kind}主要是${causes}。`,
            cause: (cause: string, count: number) => `${cause} ${count} 隻`,
            causeJoin: "、",
            starWin: "兩種動物都活過 8 季",
            starGoals: (target: number, met: number) => `完成 ${target} 個任務（完成 ${met} 個）`,
            starBalance: (target: number, share: number) => `${target}% 的時間都在綠色範圍（${share}%）`,
            score: "分",
            newBest: "・新紀錄",
            again: "再玩一局",
            menu: "換場景",
        },

        toast: {
            power: (name: string, hint: string) => `${name}：${hint}`,
            tooPoor: (name: string, cost: number) => `法力不夠，${name}要 ${cost} 點`,
            soundOn: "音效開",
            soundOff: "音效關",
            omen: (name: string, desc: string) => `${name}：${desc}`,
            stormSoon: "暴風雪要來了，用保護圈罩住草食",
            stormOver: (saved: number) => (saved > 0 ? `暴風雪過了，你護住 ${saved} 隻草食` : "暴風雪過了"),
            springDry: "水窪乾了，這裡暫時長不出草",
        },

        /** The one line above the powers: what matters most right now. */
        advice: {
            fire: "起火了！對著火下雨",
            stormSoon: (seconds: number) => `暴風雪 ${seconds} 秒後到，用保護圈罩住草食`,
            storm: "暴風雪來了，護住還沒被掃到的草食",
            fewCarnivores: (count: number) => `肉食只剩 ${count} 隻，把肉丟到牠們旁邊`,
            fewHerbivores: (count: number) => `草食只剩 ${count} 隻，用保護圈護住牠們`,
            manyCarnivores: "肉食太多，草食快被吃光了，可以用閃電",
            manyHerbivores: "草食太多，草會被吃光，可以用閃電",
            bareGround: "草快沒了，在草食附近下雨",
            springFading: "水窪快乾了，在旁邊的新地方下雨",
            noSpring: "沒有水窪就沒有草，在草食旁邊下雨",
            first: "選下面一種，再點地圖上的位置",
            tipJoin: "；",
        },
    },

    welcome: {
        challenge: "開始遊戲",
        challengeNote: "你是老天爺，讓兩種動物活過 8 季",
        observe: "不玩遊戲，只看動物",
        intro: "選一個場景，看<em>草食</em>和<em>肉食</em>動物怎麼過日子。<b>點一隻動物</b>，可以看牠的體力和記得的事。",
        sceneLabel: "或只看動物：選場景",
        scenes: {
            Grassland: { name: "草原", desc: "草多，兩種動物都好過" },
            "Ice Age": { name: "冰河", desc: "草少，動物要走遠一點找吃的" },
            Desert: { name: "沙漠", desc: "草很少但很營養，乾季很長" },
        } as Record<string, { name: string; desc: string }>,
        reproductionLabel: "動物怎麼生寶寶",
        reproduction,
        start: "開始看",
        cancel: "取消",
        closeTitle: "取消，回到畫面",
        keys: "空白鍵 暫停 · +/− 速度 · R 重新開始 · Esc 取消",
    },

    controls: {
        pause: "⏸ 暫停",
        resume: "▶ 繼續",
        pauseTitle: "空白鍵",
        slower: "放慢",
        faster: "加快",
        speed: (steps: number) => `${steps} 步/秒`,
        restart: "↻ 重來",
        restartTitle: "用同樣的設定重新開始（R）",
        camera: "🎯 全圖",
        cameraTitle: "回到看得到整張地圖的樣子",
        setup: "⚙ 設定",
        setupTitle: "換場景、生寶寶的方式或語言",
        sandbox: "🧪 動手改",
        sandboxTitle: "邊看邊改，例如讓草長快一點",
        end: "⏹ 結束",
        endTitle: "結束這一局",
        live: "◀ 回到現在",
    },

    hud: {
        running: "進行中",
        paused: "已暫停",
        ended: "已結束",
        natural: "🍃 自然",
        changed: (count: number) => `🧪 改過 ${count} 次`,
        clock: (step: string, plants: number, pace: string) =>
            `第 ${step} 步 · 草 ${plants} 叢${pace && ` · ${pace}`}`,
        paces: { slow: "草長得慢", normal: "草長得普通", fast: "草長得快" },
        speciesMeta: (energy: number, generation: number, born: number, died: number) =>
            `平均體力 ${energy} · 第 ${generation} 代 · 新生 ${born} · 死亡 ${died}`,
        kinNone: "還沒有肉食吃過屍體",
        /** `sides` is empty, or what `kinSides` made of the two directions. */
        kin: (meals: number, percent: number, sides: string) => `吃到親人屍體 ${meals} 次（占 ${percent}%${sides}）`,
        kinSides: (elders: number, young: number) => `，長輩 ${elders}、晚輩 ${young}`,
        rescues: (count: number) => `電腦幫忙 ${count} 次`,
        noRescues: "電腦不會幫忙",
        pack: (percent: number) => `成群行動 ${percent}%`,
        solitary: (percent: number) => `各走各的（成群 ${percent}%）`,
        socialTitle: "點一下，切換成群行動或各走各的",
        download: "下載",
        downloadTitle: "把學到的腦存成檔案",
        tabCounts: "數量",
        tabFamily: "家族",
        grass: "草",
        season: "草的生長季節",
        depthMean: "平均第幾代",
        depthMost: "最多第幾代",
        kinAlive: "長輩還活著",
        kinNearest: (value: string) => `最近的長輩差 ${value} 代`,
        open: "詳細",
        fold: "收起",
        keys: "空白鍵 暫停 · +/− 速度 · R 重新開始",
        overTitle: (kind: string) => `${kind}死光了`,
        overSub: (step: string, changed: boolean) => `這一局走了 ${step} 步${changed ? "，中間你動手改過" : ""}`,
        overRestart: "再來一局",
    },

    inspector: {
        /** One animal, for the heading of its card. */
        animals: { herbivore: "草食動物", carnivore: "肉食動物" },
        steps: (count: number) => `${count} 步`,
        ofSteps: (count: number, most: number) => `${count} / ${most} 步`,
        ago: (count: number) => `${count} 步前`,
        energy: "體力",
        age: "年齡",
        generation: "第幾代",
        meals: "吃過幾次",
        fitness: "生存分數",
        cooldown: "多久後能再生",
        speed: "最快速度",
        sight: "看得多遠",
        memories: "記得幾件事",
        state: "狀態",
        young: (parentId: number | string) => `還小，跟著 #${parentId} 長大`,
        gone: "☠ 已經死了，這是最後的樣子",
        memoryTitle: (count: number) => `記得的事 · 最近 ${count} 件`,
        memoryNone: "還沒吃過東西，沒有記憶",
        memoryHead: ["像現在嗎", "轉哪邊", "得到體力", "多久前"],
        turns: { left: "左轉", straight: "直走", right: "右轉" },
        mealTitle: (count: number) => `吃過的 · 最近 ${count} 次 `,
        mealSum: (plants: number, prey: number, carrion: number) => `草 ${plants} · 獵物 ${prey} · 屍體 ${carrion}`,
        mealKin: (count: number) => `親人 ${count}`,
        mealNone: "還沒吃過東西",
        mealHead: ["吃了什麼", "得到體力", "第幾代", "多久前"],
        mealNames: { plant: "草", prey: "獵物", carrion: "屍體" },
        kinNames: { ancestor: "長輩", descendant: "晚輩" },
        kinMealTitle: (generations: number) => `吃到親人的屍體，差 ${generations} 代`,
        corpse: (id: number) => `屍體 #${id}`,
        corpseWho: "原本是",
        corpseWhoValue: (id: number, generation: number) => `#${id}（第 ${generation} 代）`,
        corpseWhy: "怎麼死的",
        corpseWhen: "死了多久",
        corpseEnergy: "還剩多少肉",
        plant: (id: number) => `草叢 #${id}`,
        bites: "還能吃幾口",
        plantEnergy: "營養",
        plantEnergyValue: (now: string, full: number, bite: string) => `${now} / ${full}（一口 ${bite}）`,
        fertile: "會長新草嗎",
        fertileValue: "隨時都會",
        origin: "怎麼長出來的",
        originSprout: "從旁邊的草長過來",
        originSeed: "種子飄過來",
        plantGone: "☠ 已經被吃光，這是最後的樣子",
    },

    sandbox: {
        title: "🧪 動手改",
        notice: "改了之後，這一局會標成「改過」，不算自然發展的結果。",
        reproductionLabel: "動物怎麼生寶寶",
        now: (description: string) => `現在：${description}`,
        growth: "草長多快：",
        addLabel: "馬上加東西",
        burst: (tufts: number) => `🌧️ 下一場雨（多 ${tufts} 叢草）`,
        log: "改過的紀錄",
        logCount: (count: number) => `（${count} 次）`,
        logNone: "還沒改過",
        logItem: (step: number, what: string) => `第 ${step} 步：${what}`,
        changedReproduction: (label: string) => `生寶寶改成「${label}」`,
        changedGrowth: (rate: string) => `草的生長速度改成 ${rate}`,
        changedBurst: (tufts: string) => `多了 ${tufts} 叢草`,
    },

    /** Shown when a label marked with a question mark is tapped. */
    help: {
        omen: "這一季會發生的事。每季不一樣，上一季結束時會先告訴你。",
        goal: "這一季結束的那一刻會檢查，做到了法力 +3。沒做到也不會輸。",
        herbivore: "綠色範圍是 25 到 90 隻。太少會死光，太多會把草吃光。",
        carnivore: "綠色範圍是 5 到 22 隻。太少會死光，太多會把草食吃光。",
        mana: "用一次扣幾點，寫在按鈕右上角。會自己慢慢恢復，兩種動物都在綠色範圍時更快。",
        clock: "動物每動一下算一步。草有生長季節，時快時慢。",
        species: "橫條是平均體力。新生和死亡，算的是最近 100 步。",
        kin: "肉食會吃屍體，有時剛好是自己的長輩或晚輩。",
        rescue: "肉食快死光、肉食太多或草食太少時，電腦會自動出手調整，不是動物自己撐過來的。",
        family: "第幾代：從一開始那批動物算起。長輩還活著：有多少動物的爸媽或祖先還活著。",
    },
};

export type Messages = typeof zhHant;
export type HelpId = keyof Messages["help"];
