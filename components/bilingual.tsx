export type Copy = { en: string; zh: string };

export function Bilingual({ copy }: { copy: Copy }) {
  return (
    <>
      <span className="block">{copy.en}</span>
      <span lang="zh-Hant" className="block">
        {copy.zh}
      </span>
    </>
  );
}

export function BilingualInline({ copy }: { copy: Copy }) {
  return (
    <>
      {copy.en} <span lang="zh-Hant">{copy.zh}</span>
    </>
  );
}
