import { Rnd } from "react-rnd";
import { unrotateDelta } from "../lib/layerPointer";

type ResizeStartArgs = Parameters<Rnd["onResizeStart"]>;

/**
 * react-rnd for boxes that live inside PdfViewer's CSS-rotated `.page-transform`.
 *
 * Rnd and the two libraries under it work along the screen's axes: they compare
 * bounding rects and use raw clientX/clientY movement. On a rotated page those
 * aren't the axes x/y/width/height are stored in, so boxes were drawn away from
 * their stored position, and dragged and resized in the wrong direction. The
 * overrides below keep all of it in the page's own unrotated space; at rotation 0
 * they change nothing.
 *
 * Pass the page's rotation as `data-page-rotation`. (Rnd forwards props it
 * doesn't know to the DOM element, so this has to be a valid attribute.) It is
 * read on every event because a page can be rotated while its boxes are mounted.
 *
 * Relies on internals of react-rnd 10.5, react-draggable 4.6 and re-resizable
 * 6.11; e2e/rotated-edits.spec.ts covers each of them.
 */
export class PageRnd extends Rnd {
  private handlersWrapped = false;

  private get rotation(): number {
    return Number(this.props["data-page-rotation"]) || 0;
  }

  override componentDidMount() {
    // Before super, whose forced update passes the wrapped drag handlers down.
    this.wrapPointerHandlers();
    super.componentDidMount();
  }

  /** The layer has no padding or border and the box sits at its top left, so the
   * offset is always zero. Rnd would measure it from bounding rects. */
  override updateOffsetFromParent() {
    this.offsetFromParent = { left: 0, top: 0 };
    return this.offsetFromParent;
  }

  override onResizeStart(...args: ResizeStartArgs) {
    if (super.onResizeStart(...args) === false) return false;
    const parent = this.getParent();
    if (this.props.bounds !== "parent" || !(parent instanceof HTMLElement)) return undefined;
    // Replace both limits Rnd took from bounding rects: a dragged edge may go as
    // far as the page edge it faces, and the other axis isn't limited at all. (Rnd
    // sets both for top and left handles, which would shrink an overhanging box.)
    const { x, y } = this.originalPosition;
    const { width, height } = this.resizable.size;
    let { maxWidth, maxHeight } = this.getMaxSizesFromProps();
    const direction = args[1].toLowerCase();
    if (direction.includes("left")) maxWidth = x + width;
    if (direction.includes("right")) maxWidth = parent.offsetWidth - x;
    if (direction.includes("top")) maxHeight = y + height;
    if (direction.includes("bottom")) maxHeight = parent.offsetHeight - y;
    this.setState({ maxWidth, maxHeight });
    return undefined;
  }

  private wrapPointerHandlers() {
    // StrictMode mounts the same instance twice; wrapping twice would rotate twice.
    if (this.handlersWrapped) return;
    this.handlersWrapped = true;

    const { draggable, resizable } = this;
    for (const name of ["onDragStart", "onDrag", "onDragStop"] as const) {
      const original = draggable[name];
      draggable[name] = (event, data) => {
        const delta = unrotateDelta({ x: data.deltaX, y: data.deltaY }, this.rotation);
        return original(event, { ...data, deltaX: delta.x, deltaY: delta.y });
      };
    }

    const newSize = resizable.calculateNewSizeFromDirection.bind(resizable);
    resizable.calculateNewSizeFromDirection = (clientX, clientY) => {
      const start = resizable.state.original;
      const delta = unrotateDelta({ x: clientX - start.x, y: clientY - start.y }, this.rotation);
      return newSize(start.x + delta.x, start.y + delta.y);
    };
  }
}
