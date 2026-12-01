/** Normalize a Tactiq export or pasted text without altering its contents.
 * This adapter can be replaced by another ingestion source; its consumer needs
 * only the returned text and label. Files must be UTF-8 or BOM-marked UTF-16 TXT.
 */
export async function readTactiqInput({ file, text, label } = {}) {
  const hasFile = file != null;
  const hasText = text != null && text !== '';
  if (hasFile === hasText)
    throw new Error('TXT 파일 또는 붙여넣은 텍스트 중 하나를 선택해 주세요.');
  let result;
  if (hasFile) {
    if (
      typeof file.name !== 'string' ||
      !/\.txt$/i.test(file.name) ||
      typeof file.arrayBuffer !== 'function'
    )
      throw new Error('TXT 파일만 가져올 수 있습니다.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let encoding = 'utf-8';
    let offset = 0;
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
    else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      encoding = 'utf-16le';
      offset = 2;
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      encoding = 'utf-16be';
      offset = 2;
    }
    try {
      result = new TextDecoder(encoding, { fatal: true }).decode(
        bytes.subarray(offset)
      );
    } catch {
      throw new Error(
        '파일을 읽을 수 없습니다. UTF-8 또는 BOM이 있는 UTF-16 TXT 파일을 사용해 주세요.'
      );
    }
  } else {
    if (typeof text !== 'string') throw new Error('텍스트를 입력해 주세요.');
    result = text;
  }
  if (!result.trim()) throw new Error('내용이 비어 있습니다.');
  if (result.includes('\0')) throw new Error('올바른 텍스트 파일이 아닙니다.');
  if (label != null && typeof label !== 'string')
    throw new Error('이름을 확인해 주세요.');
  return {
    text: result,
    label: label?.trim() || (hasFile ? file.name : '붙여넣은 기록'),
  };
}
