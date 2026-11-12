function selectedPages(box, pageCount) {
  const count = Math.max(0, Number(pageCount) || 0)
  if (!box.repeatOnAllPages || count < 1) return []
  if (box.pageSelection === 'current') return []
  if (box.pageSelection === 'range') {
    const from = Math.max(1, Math.min(count, Number(box.pageRange?.from) || 1))
    const to = Math.max(1, Math.min(count, Number(box.pageRange?.to) || from))
    const start = Math.min(from, to)
    const end = Math.max(from, to)
    return Array.from({ length: end - start + 1 }, (_, index) => start + index)
  }
  return Array.from({ length: count }, (_, index) => index + 1)
}

export function expandRepeatedBoxes(boxes = [], pageCount = 0) {
  return boxes.flatMap((box) => {
    if (box.isRepeated || !box.repeatOnAllPages) return [box]
    const w = Math.min(1, Math.max(0, Number(box.w) || 0))
    const h = Math.min(1, Math.max(0, Number(box.h) || 0))
    const source = {
      ...box,
      originalFieldId: box.originalFieldId ?? box.id,
      x: Math.min(Math.max(0, Number(box.x) || 0), 1 - w),
      y: Math.min(Math.max(0, Number(box.y) || 0), 1 - h),
      w,
      h,
    }
    const placements = selectedPages(box, pageCount)
      .filter((page) => page !== box.page)
      .map((page) => {
        return {
          ...source,
          id: `${box.id}::repeat:${page}`,
          originalFieldId: box.id,
          isRepeated: true,
          page,
        }
      })
    return [source, ...placements]
  })
}

export function collapseRepeatedBoxes(boxes = []) {
  return boxes.filter((box) => !box.isRepeated && (!box.originalFieldId || box.originalFieldId === box.id))
}