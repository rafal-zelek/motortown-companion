import { defineComponent, h, type VNodeChild } from "vue";
import { parseInline, parseMarkdown, type Inline } from "./markdown.ts";

const inline = (nodes: Inline[]): VNodeChild[] =>
  nodes.map((node) =>
    "children" in node
      ? h(node.type, inline(node.children))
      : node.type === "code"
        ? h("code", node.text)
        : node.text,
  );

/** Author text as elements and text nodes; never as HTML. */
export default defineComponent({
  props: {
    source: { type: String, required: true },
    /** A single line, without paragraph or list elements. */
    line: Boolean,
  },
  setup: (props) => () =>
    props.line
      ? inline(parseInline(props.source))
      : parseMarkdown(props.source).map((block) =>
          block.type === "p"
            ? h("p", inline(block.children))
            : h(
                block.type,
                block.items.map((item) => h("li", inline(item))),
              ),
        ),
});
