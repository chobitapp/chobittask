import { describe, expect, it } from "vitest";
import { parseDateText, parseQuickAdd } from "../src/lib/parse";

// 2026-12-07 は月曜日
const today = "2026-12-07";
const p = (s: string) => parseQuickAdd(s, today);

describe("parseQuickAdd: 日付", () => {
  it.each([
    ["明日 牛乳を買う", "2026-12-08", "牛乳を買う"],
    ["牛乳を買う 明日", "2026-12-08", "牛乳を買う"],
    ["今日 掃除", "2026-12-07", "掃除"],
    ["明後日 歯医者", "2026-12-09", "歯医者"],
    ["3日後 返信する", "2026-12-10", "返信する"],
    ["来週 振り返り", "2026-12-14", "振り返り"],
    ["金曜 飲み会", "2026-12-11", "飲み会"],
    ["月曜 定例", "2026-12-14", "定例"],
    ["来週水曜 打ち合わせ", "2026-12-16", "打ち合わせ"],
    ["今週末 大掃除", "2026-12-12", "大掃除"],
    ["12/25 プレゼント", "2026-12-25", "プレゼント"],
    ["1月5日 仕事始め", "2027-01-05", "仕事始め"],
    ["2027-03-01 更新", "2027-03-01", "更新"],
    ["20日 支払い", "2026-12-20", "支払い"],
    ["5日 支払い", "2027-01-05", "支払い"],
    ["月末 締め", "2026-12-31", "締め"],
    ["tomorrow buy milk", "2026-12-08", "buy milk"],
    ["明日までにレポート提出", "2026-12-08", "レポート提出"],
    ["明日の会議資料", "2026-12-08", "会議資料"],
  ])("%s", (input, date, title) => {
    const r = p(input);
    expect(r.due?.date).toBe(date);
    expect(r.title).toBe(title);
  });

  it("単語の一部は日付とみなさない", () => {
    const r = p("明日香に連絡");
    expect(r.due).toBeNull();
    expect(r.title).toBe("明日香に連絡");
  });

  it("日付が無ければ due は null", () => {
    expect(p("本を読む").due).toBeNull();
  });
});

describe("parseQuickAdd: 時刻", () => {
  it.each([
    ["明日 15時 会議", "2026-12-08", "15:00", "会議"],
    ["明日15時に会議", "2026-12-08", "15:00", "会議"],
    ["午後3時半 電話", "2026-12-07", "15:30", "電話"],
    ["10:30 ミーティング", "2026-12-07", "10:30", "ミーティング"],
    ["金曜 9am ジム", "2026-12-11", "09:00", "ジム"],
    ["夜8時 ストレッチ", "2026-12-07", "20:00", "ストレッチ"],
  ])("%s", (input, date, time, title) => {
    const r = p(input);
    expect(r.due).toEqual({ date, time });
    expect(r.title).toBe(title);
  });
});

describe("parseQuickAdd: 繰り返し", () => {
  it("毎日", () => {
    const r = p("毎日 日記を書く");
    expect(r.recurrence).toEqual({ unit: "day", interval: 1 });
    expect(r.due?.date).toBe(today);
    expect(r.title).toBe("日記を書く");
  });

  it("毎週月・水・金", () => {
    const r = p("毎週月・水・金 ジム");
    expect(r.recurrence).toEqual({ unit: "week", interval: 1, weekdays: [1, 3, 5] });
    expect(r.due?.date).toBe("2026-12-07");
    expect(r.title).toBe("ジム");
  });

  it("毎週金曜", () => {
    const r = p("毎週金曜 週報");
    expect(r.recurrence).toEqual({ unit: "week", interval: 1, weekdays: [5] });
    expect(r.due?.date).toBe("2026-12-11");
  });

  it("平日 8時", () => {
    const r = p("平日 8時 メール確認");
    expect(r.recurrence).toEqual({ unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5] });
    expect(r.due).toEqual({ date: "2026-12-07", time: "08:00" });
  });

  it("毎月25日", () => {
    const r = p("毎月25日 家賃");
    expect(r.recurrence).toEqual({ unit: "month", interval: 1 });
    expect(r.due?.date).toBe("2026-12-25");
  });

  it("毎月3日は過ぎていれば来月", () => {
    expect(p("毎月3日 引き落とし確認").due?.date).toBe("2027-01-03");
  });

  it("3日ごと / 1日おき / 隔週", () => {
    expect(p("3日ごと 水やり").recurrence).toEqual({ unit: "day", interval: 3 });
    expect(p("1日おき 水やり").recurrence).toEqual({ unit: "day", interval: 2 });
    expect(p("隔週 1on1").recurrence).toEqual({ unit: "week", interval: 2 });
  });

  it("毎日の は助詞ごと取り除く", () => {
    expect(p("毎日の習慣チェック").title).toBe("習慣チェック");
  });
});

describe("parseQuickAdd: 優先度・プロジェクト・AI", () => {
  it("すべてを組み合わせる", () => {
    const r = p("明日 企画書を書く #仕事 p1 @ai");
    expect(r).toMatchObject({
      title: "企画書を書く",
      due: { date: "2026-12-08" },
      priority: 1,
      projectName: "仕事",
      assignee: "ai",
    });
    expect(r.tokens.map((t) => t.kind)).toEqual(["date", "project", "priority", "ai"]);
  });

  it("全角でも解釈する", () => {
    const r = p("明日　レポート　ｐ２　＃仕事");
    expect(r.priority).toBe(2);
    expect(r.projectName).toBe("仕事");
    expect(r.title).toBe("レポート");
  });

  it("文中の # や p は誤認しない", () => {
    const r = p("C#の勉強 help1");
    expect(r.projectName).toBeNull();
    expect(r.priority).toBeNull();
    expect(r.title).toBe("C#の勉強 help1");
  });

  describe("空白を含むプロジェクト名", () => {
    const names = ["Side Project", "Team Daily", "仕事", "仕事 A"];
    const pn = (s: string) => parseQuickAdd(s, today, names);

    it("既存の名前なら空白ごと読み取る", () => {
      const r = pn("明日 企画を練る #Side Project p2");
      expect(r.projectName).toBe("Side Project");
      expect(r.title).toBe("企画を練る");
      expect(r.priority).toBe(2);
      expect(r.due?.date).toBe("2026-12-08");
    });

    it("大文字小文字・全角・空白の数が違っても既存の名前に揃える", () => {
      const r = pn("資料　＃ｓｉｄｅ　　ｐｒｏｊｅｃｔ");
      expect(r.projectName).toBe("Side Project");
      expect(r.title).toBe("資料");
    });

    it("名前の一部が他の規則に先取りされない", () => {
      const r = pn("振り返り #Team Daily");
      expect(r.projectName).toBe("Team Daily");
      expect(r.recurrence).toBeNull();
      expect(r.title).toBe("振り返り");
    });

    it("前方が重なる名前は長い方を優先する", () => {
      expect(pn("見積 #仕事 A").projectName).toBe("仕事 A");
      expect(pn("見積 #仕事 B").projectName).toBe("仕事");
      expect(pn("見積 #仕事 B").title).toBe("見積 B");
    });

    it("名前の途中で単語が続く時は既存の名前とみなさない", () => {
      const r = pn("#Side Projects の整理");
      expect(r.projectName).toBe("Side");
      expect(r.title).toBe("Projects の整理");
    });

    it("トークンの位置は元の文字列と一致する", () => {
      const input = "買い物　＃Ｓｉｄｅ Ｐｒｏｊｅｃｔ 明日";
      const r = pn(input);
      expect(r.tokens.map((t) => t.text)).toEqual(["＃Ｓｉｄｅ Ｐｒｏｊｅｃｔ", "明日"]);
      for (const t of r.tokens) expect(input.slice(t.start, t.end)).toBe(t.text);
    });
  });

  it("トークンの位置は元の文字列と一致する", () => {
    const input = "買い物 明日 #家";
    const r = p(input);
    for (const t of r.tokens) expect(input.slice(t.start, t.end)).toBe(t.text);
  });
});

describe("parseDateText", () => {
  it("自然文の日付を解釈する", () => {
    expect(parseDateText("来週金曜 10時", today)).toEqual({
      due: { date: "2026-12-18", time: "10:00" },
      recurrence: null,
    });
  });

  it("読めなければ null", () => {
    expect(parseDateText("あいうえお", today)).toBeNull();
  });
});
