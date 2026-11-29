const fs = require('node:fs');
const path = require('node:path');

/**
 * 极限瘦身钩子：仅保留简体中文与英文语言包（zh-CN.pak / en-US.pak），删除其余 50+ 冗余语言包（立省 ~30MB）。
 */
exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  if (!fs.existsSync(localesDir)) return;

  const keep = new Set(['zh-CN.pak', 'en-US.pak']);
  let removedCount = 0;
  for (const file of fs.readdirSync(localesDir)) {
    if (!keep.has(file)) {
      fs.rmSync(path.join(localesDir, file), { force: true });
      removedCount++;
    }
  }
  console.log(`[afterPack] 已剔除 ${removedCount} 个冗余语言包，大幅压缩体积。`);
};
