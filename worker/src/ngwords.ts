/**
 * 番付に載せる名前のチェック。中身はゲームの画面と同じもの（src/engine/playerName.ts）を使う。
 * 完全ではないので、すり抜けた名前は管理用 API で非表示にする。
 */
import { checkName } from '../../src/engine/playerName';

export { NAME_PROBLEM_TEXT, checkName, cleanName, safeName } from '../../src/engine/playerName';

export function hasNgWord(name: string): boolean {
  return checkName(name) !== null;
}
