const assert = require('assert');
const { inferInstallDir } = require('../src/main/path-utils');

const cases = [
  // 标准 UE 布局：Binaries/Win64 上两级
  ['C:\\Games\\Foo\\Binaries\\Win64\\Foo.exe', 'C:\\Games\\Foo'],
  // Binaries 布局：上一级
  ['C:\\Games\\Foo\\Binaries\\Foo.exe', 'C:\\Games\\Foo'],
  // 普通布局：exe 所在目录
  ['C:\\Games\\Foo\\Foo.exe', 'C:\\Games\\Foo'],
  // 正斜杠输入
  ['C:/Games/Foo/Binaries/Win64/Foo.exe', 'C:\\Games\\Foo'],
  // 大小写不敏感
  ['C:/Games/Foo/binaries/win64/Foo.exe', 'C:\\Games\\Foo'],
  // Win32 / x64 目录
  ['D:\\Games\\Bar\\Binaries\\Win32\\Bar.exe', 'D:\\Games\\Bar'],
  ['D:\\Games\\Bar\\Binaries\\x64\\Bar.exe', 'D:\\Games\\Bar'],
  // 空值/非法输入
  ['', ''],
  [null, ''],
  [undefined, ''],
];

cases.forEach(([input, expected]) => {
  assert.strictEqual(
    inferInstallDir(input),
    expected,
    `inferInstallDir(${JSON.stringify(input)}) 期望 ${expected}，实际 ${inferInstallDir(input)}`
  );
});

console.log(`path-utils: ${cases.length} cases passed`);
