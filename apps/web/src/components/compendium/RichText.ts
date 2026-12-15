import { computed, defineComponent, h, type PropType, type VNode } from "vue";
import { RouterLink } from "vue-router";
import { parseMarkdown, type Block, type Inline } from "./markdown.js";
import { byName, entryRoute } from "./compendium.js";

// Renders compendium Markdown-ish text as VNodes (never v-html). Italic
// spans that exactly name a spell, item, monster or condition become links,
// e.g. "*Dancing Lights*" in a class feature.
export default defineComponent({
  name: "RichText",
  props: {
    text: { type: String as PropType<string | null | undefined>, default: "" },
    // Text rendered inline (as a <span>) before the first paragraph, e.g. a
    // monster action's bold name.
    lead: { type: String, default: "" },
    selfId: { type: String, default: "" },
    tag: { type: String, default: "div" },
  },
  setup(props) {
    const blocks = computed(() => parseMarkdown(props.text));

    function inline(parts: Inline[]): (VNode | string)[] {
      return parts.map((part) => {
        if (part.t === "text") return part.s;
        if (part.t === "b") return h("strong", part.s);
        const trimmed = part.s.replace(/[.,;:]+$/, "");
        const target = byName.value.get(trimmed.toLowerCase());
        const content =
          target && target.id !== props.selfId
            ? h(RouterLink, { to: entryRoute(target), class: "cx-link" }, () => part.s)
            : part.s;
        return part.t === "bi" ? h("strong", h("em", [content])) : h("em", [content]);
      });
    }

    function block(b: Block, index: number): VNode {
      switch (b.kind) {
        case "p": {
          const children = inline(b.inline);
          if (index === 0 && props.lead) children.unshift(h("strong", { class: "rt-lead" }, props.lead + " "));
          return h("p", children);
        }
        case "h":
          return h(`h${Math.min(6, b.level + 2)}`, { class: "rt-heading" }, inline(b.inline));
        case "ul":
        case "ol":
          return h(b.kind, b.items.map((item) => h("li", inline(item))));
        case "quote":
          return h("blockquote", { class: "rt-quote" }, b.blocks.map((inner, j) => block(inner, j + 1)));
        case "table":
          return h("div", { class: "rt-table-wrap" }, [
            h("table", { class: "rt-table" }, [
              b.caption ? h("caption", b.caption) : null,
              b.head.length ? h("thead", h("tr", b.head.map((c) => h("th", inline(c))))) : null,
              h("tbody", b.rows.map((row) => h("tr", row.map((c) => h("td", inline(c)))))),
            ]),
          ]);
      }
    }

    return () => {
      const children = blocks.value.map(block);
      if (props.lead && blocks.value[0]?.kind !== "p") children.unshift(h("p", h("strong", { class: "rt-lead" }, props.lead)));
      return h(props.tag, { class: "rich-text" }, children);
    };
  },
});
