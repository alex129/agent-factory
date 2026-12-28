import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap10 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar6 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq6 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode2(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar6(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap10;
    exports.isNode = isNode2;
    exports.isPair = isPair;
    exports.isScalar = isScalar6;
    exports.isSeq = isSeq6;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit2(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit2.BREAK = BREAK;
    visit2.SKIP = SKIP;
    visit2.REMOVE = REMOVE;
    function visit_(key, node, visitor, path28) {
      const ctrl = callVisitor(key, node, visitor, path28);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path28, ctrl);
        return visit_(key, ctrl, visitor, path28);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path28 = Object.freeze(path28.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path28);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path28 = Object.freeze(path28.concat(node));
          const ck = visit_("key", node.key, visitor, path28);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path28);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path28) {
      const ctrl = await callVisitor(key, node, visitor, path28);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path28, ctrl);
        return visitAsync_(key, ctrl, visitor, path28);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path28 = Object.freeze(path28.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path28);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path28 = Object.freeze(path28.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path28);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path28);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path28) {
      if (typeof visitor === "function")
        return visitor(key, node, path28);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path28);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path28);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path28);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path28);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path28);
      return void 0;
    }
    function replaceNode(key, path28, node) {
      const parent = path28[path28.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit2;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit2 = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit2.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit2 = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit2.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit2 = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit2.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path28, value) {
      let v = value;
      for (let i = path28.length - 1; i >= 0; --i) {
        const k = path28[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path28) => path28 == null || typeof path28 === "object" && !!path28[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path28, value) {
        if (isEmptyPath(path28))
          this.add(value);
        else {
          const [key, ...rest] = path28;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path28) {
        const [key, ...rest] = path28;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path28, keepScalar) {
        const [key, ...rest] = path28;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path28) {
        const [key, ...rest] = path28;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path28, value) {
        const [key, ...rest] = path28;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap2 = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap2;
    exports.findPair = findPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap2 = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap2.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap2.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap2.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap2.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap2.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap2.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap2.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap2.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap2.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap2.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap2.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path28, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path28, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path28) {
        if (Collection.isEmptyPath(path28)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path28) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path28, keepScalar) {
        if (Collection.isEmptyPath(path28))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path28, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path28) {
        if (Collection.isEmptyPath(path28))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path28) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path28, value) {
        if (Collection.isEmptyPath(path28)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path28), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path28, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap2.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap10 = fc.start.source === "{";
      const fcName = isMap10 ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap10 ? YAMLMap2.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap10 && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap10 && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap10 && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap10) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap2.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap10 ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap2.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit2(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit2.BREAK = BREAK;
    visit2.SKIP = SKIP;
    visit2.REMOVE = REMOVE;
    visit2.itemAtPath = (cst, path28) => {
      let item = cst;
      for (const [field, index] of path28) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit2.parentCollection = (cst, path28) => {
      const parent = visit2.itemAtPath(cst, path28.slice(0, -1));
      const field = path28[path28.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path28, item, visitor) {
      let ctrl = visitor(item, path28);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path28.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path28);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path28) : ctrl;
    }
    exports.visit = visit2;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar6 = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar6;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs18 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs18, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs18);
              } else {
                Object.assign(it, { key: fs18, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs18 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs18, sep: [] });
              else if (it.sep)
                this.stack.push(fs18);
              else
                Object.assign(it, { key: fs18, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument3(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument3(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument3;
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit2 = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap2.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit2.visit;
    exports.visitAsync = visit2.visitAsync;
  }
});

// scripts/check.ts
import { pathToFileURL } from "node:url";

// hooks/lib/project-root.ts
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_TIMEOUT_MS = 2e3;
function gitOutput(cwd, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT_MS }).trim();
  } catch {
    return "";
  }
}
var gitTopLevel = (cwd) => gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  const directory = resolve(isNonEmptyString(cwd) ? cwd : process.cwd());
  return gitTopLevel(directory) || directory;
}

// scripts/escape-regexp.ts
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// scripts/build/project-text.ts
import path4 from "node:path";

// scripts/binding-text-reader.ts
var PROJECT_BINDING_FILE = "harness/project.yaml";

// scripts/plain-object.ts
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// scripts/project-binding/constants.ts
var HARNESS_ENVIRONMENT_ID = "harness";
var HARNESS_ENVIRONMENT_PATHS = ["harness/", "agent-factory/", ".agent-factory/", ".agents/skills/", ".claude/routines/"];
var PROJECT_TOKEN = /\{\{project:([^}]*)\}\}/g;

// scripts/project-binding/project-keys.ts
var LIST_SEPARATOR = ", ";
var MissingProjectKeyError = class extends Error {
  key;
  constructor(key) {
    super(`unknown project key "${key}"`);
    this.key = key;
  }
};
function isScalar(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
function isEntryList(value) {
  return Array.isArray(value) && value.every((item) => isPlainObject(item) && typeof item.id === "string");
}
function childOf(value, segment) {
  if (isPlainObject(value) && segment in value) return { found: true, child: value[segment] };
  if (isEntryList(value)) {
    const entry = value.find((item) => item.id === segment);
    if (entry !== void 0) return { found: true, child: entry };
  }
  return { found: false };
}
function resolveProjectKey(binding, dottedKey) {
  let value = binding;
  for (const segment of dottedKey.split(".")) {
    const step = childOf(value, segment);
    if (!step.found) throw new MissingProjectKeyError(dottedKey);
    value = step.child;
  }
  if (isScalar(value)) return String(value);
  if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(LIST_SEPARATOR);
  throw new Error(`project key "${dottedKey}" is not a scalar or a list of scalars`);
}

// scripts/project-binding/retired-keys.ts
var RETIRED_KEYS = [
  { key: "environments[].scoped_checks", renamedTo: "checks" },
  { key: "environments[].ui.evidence", hint: "removed: declare UI-evidence runs in `environments[].tests` with `captures: true`", decide: true },
  { key: "tests.red", hint: "removed: declare the project's test runs in `environments[].tests`", decide: true },
  { key: "tests.close", hint: "removed: declare the project's test runs in `environments[].tests`", decide: true },
  { key: "tests.verification.backend_unit", hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
  { key: "tests.verification.web_unit", hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
  { key: "tests.verification.shared", hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
  { key: "tests.verification.web_typecheck_lint", hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
  { key: "tests.verification.unit_file_run", renamedTo: "tests.unit.run_file" },
  { key: "tests.verification.stub_search_roots", hint: "removed: delete it" },
  { key: "tests.verification.root_typecheck", hint: "removed: delete it" },
  { key: "tests.verification.package_filter_aliases", hint: "removed: delete it" },
  { key: "tests.verification.unit_project_alias", hint: "removed: delete it" },
  { key: "graph.unpack", renamedTo: "graph.setup" },
  { key: "graph.branch", hint: "removed: `graph.setup` says how to obtain the graph" },
  { key: "graph.local", hint: "removed: `graph.setup` says how to obtain the graph" },
  { key: "ci.watch_runner", hint: "removed: the core runs its own watcher" },
  {
    key: "ci.names.publish_ui_evidence",
    hint: "removed: the delivery publishes the UI captures itself, so delete your project's own publish job and cleanup workflow; `ci.ui_evidence.branch: none` keeps publication off",
    decide: true
  },
  { key: "ci.ui_evidence.burn_in_artifact", hint: "removed: delete it, the delivery publishes the UI captures itself", decide: true }
];
var RETIRED_DEFAULTS = [
  {
    key: "reports.texts.review_approved",
    previous: ["Approved by the panel at <sha> (<n> rounds). Commits after <sha> were not reviewed by the panel."]
  },
  {
    key: "reports.templates.follow_up",
    previous: [
      [
        "### N. <short title> (<report and finding, or file:line and evidence>)",
        "What: 1\u20132 lines and a concrete example.",
        "Why not here: <the hard signal that applies>.",
        "Options (best first):",
        "  a) <option> \u2014 Recommended. Size <S/M/L>.",
        "  b) <option>. Size <\u2026>.",
        'Decide: answer "implement follow-up N" to do it in this PR, "create the issue" to open it or "do nothing" to drop it; without an answer nothing is created.'
      ].join("\n")
    ]
  },
  {
    key: "reports.templates.rollback",
    previous: ["**Level: none** \u2014 the fixture has no migrations\n\nRollback procedure: revert the commit."]
  }
];
var CONVERTED_KEY_HINTS = {
  "environments[].test_command": "removed: declare `environments[].tests` `{id: unit, run: \u2026}`",
  test_commands: "removed: an environment's gate is its `checks` and then the `run` of the `unit` entry of `environments[].tests`",
  "tests.unit": "removed: declare a `unit` entry in `environments[].tests`",
  "tests.kinds": "removed: declare each kind in `environments[].tests`",
  "tests.kinds[].run": "named `run_file` in `environments[].tests`",
  "tests.kinds[].environment": "removed: the kind is declared under its environment in `environments[].tests`",
  "environments[].tests.unit_projects": "removed: it is `unit_projects` of the `unit` entry of `environments[].tests`",
  "environments[].tests[].run": "named `run_file`: `run` is the whole suite, of `unit` only",
  "tests.verification.unit_file_run": "renamed to `run_file` of the `unit` entry of `environments[].tests`"
};
var UNKNOWN_KEY_HINTS = {
  ...Object.fromEntries(
    RETIRED_KEYS.map((retired) => [retired.key, retired.renamedTo === void 0 ? retired.hint : `renamed to \`${retired.renamedTo}\``])
  ),
  ...CONVERTED_KEY_HINTS
};
function withListForm(key) {
  return key.replace(/^environments\.[^.[\]]+\./, "environments[].").replace(/^tests\.kinds\.[^.]+\./, "tests.kinds[].");
}
function retiredKeyHint(key) {
  const segments = withListForm(key).split(".");
  while (segments.length > 0) {
    const hint = UNKNOWN_KEY_HINTS[segments.join(".")];
    if (hint !== void 0) return hint;
    segments.pop();
  }
  return void 0;
}

// scripts/project-binding/test-declarations.ts
var UNIT_TEST_ID = "unit";
function unitTestOf(environment) {
  return environment.tests.find((test) => test.id === UNIT_TEST_ID);
}
function gateCommands(environment) {
  const run = unitTestOf(environment)?.run;
  return [...environment.checks ?? [], ...run === void 0 ? [] : [run]];
}
function unitTests(binding) {
  return binding.environments.flatMap((environment) => {
    const unit = unitTestOf(environment);
    if (unit === void 0) return [];
    const { id: _id, ...declared } = unit;
    return [{ environment: environment.id, ...declared }];
  });
}
function testKinds(binding) {
  return binding.environments.flatMap(
    (environment) => environment.tests.filter((test) => test.id !== UNIT_TEST_ID).map((test) => ({ ...test, environment: environment.id }))
  );
}

// scripts/project-binding/schema-types.ts
var STRING = { type: "string" };
var NUMBER = { type: "number" };
var BOOLEAN = { type: "boolean" };
var STRINGS = { type: "list", of: STRING };
var RULE_APP_RANK = { type: "rule-app-rank" };
function shape(fields) {
  return { type: "object", fields };
}
function listOf(of, idKey) {
  return { type: "list", of, idKey };
}
function strictShape(fields) {
  return { type: "object", fields, strict: true };
}
function optional(schema) {
  return { ...schema, optional: true };
}

// scripts/project-binding/environment-schema.ts
var UNIT_FIELDS = { id: STRING, files: STRINGS, run: optional(STRING), run_file: STRING, unit_projects: optional(STRINGS), dir: optional(STRING) };
var KIND_FIELDS = {
  id: STRING,
  files: STRINGS,
  skill: STRING,
  run_file: STRING,
  dir: optional(STRING),
  before: optional(STRINGS),
  checks: optional(STRINGS),
  ready: optional(STRING),
  captures: BOOLEAN,
  in_session: BOOLEAN
};
var TEST_ENTRY_SCHEMA = {
  ...strictShape({ ...UNIT_FIELDS, ...KIND_FIELDS }),
  variant: (entry) => entry.id === UNIT_TEST_ID ? UNIT_FIELDS : KIND_FIELDS
};
var ENVIRONMENT_SCHEMA = strictShape({
  id: STRING,
  label: STRING,
  tasks_rank: NUMBER,
  explore_signal: STRING,
  paths: STRINGS,
  docs: shape({ path: STRING, read_in_full: STRINGS, conventions: STRING }),
  skills: listOf(shape({ topic: STRING, names: STRINGS })),
  checks: optional(STRINGS),
  batch: shape({ green_batches: STRING, strategy: STRING, parallel: STRING }),
  rules_app: RULE_APP_RANK,
  security_review: BOOLEAN,
  domain_design_paths: STRINGS,
  domain_design_skills: STRINGS,
  ui: optional(shape({ source: STRING, captures: optional(BOOLEAN) })),
  tests: { ...listOf(TEST_ENTRY_SCHEMA, "id"), uniqueIds: true }
});
var VERIFICATION_SCHEMA = shape({
  package_typecheck: STRING,
  dist_packages: STRINGS,
  dist_build: optional(STRING),
  harness_build: optional(STRING),
  harness_check: optional(STRING),
  harness_test: optional(STRING),
  harness: optional(STRING)
});
var TESTS_SCHEMA = strictShape({
  support: STRINGS,
  ui_evidence_dir: STRING,
  services_check: optional(STRING),
  verification: VERIFICATION_SCHEMA
});

// scripts/project-binding/key-paths.ts
function bindingError(keyPath, problem) {
  return new Error(`${PROJECT_BINDING_FILE}: ${keyPath} ${problem}`);
}
function hintedProblem(problem, hint) {
  return hint === void 0 ? problem : `${problem} \u2014 ${hint}`;
}
function childPath(parent, key) {
  return parent === "" ? key : `${parent}.${key}`;
}
function itemPath(parent, item, index, idKey) {
  const id = idKey !== void 0 && isPlainObject(item) && typeof item[idKey] === "string" ? item[idKey] : String(index);
  return `${parent}[${id}]`;
}

// scripts/project-binding/schema.ts
var MIGRATIONS_SCHEMA = shape({
  tool: STRING,
  folder: STRING,
  migration_file: STRING,
  lock_file: STRING,
  applied_table: STRING,
  schema: STRING,
  seed: STRING,
  codec: STRING,
  codec_skill: STRING,
  migrate_command: STRING,
  skill: STRING,
  rollback_runbook: STRING,
  rollback_runbook_url: STRING
});
var HOOKS_BINDING_SCHEMA = optional(
  strictShape({
    session_start: optional(STRINGS),
    stop: optional(STRINGS),
    global: optional(STRINGS),
    roles: optional({ type: "map", of: STRINGS })
  })
);
var BINDING_SCHEMA = shape({
  hooks: HOOKS_BINDING_SCHEMA,
  harness: optional(shape({ docs: shape({ path: STRING, read_in_full: STRINGS }) })),
  product: shape({ name: STRING, description: STRING, agents_title: STRING, per_developer_connectors: STRINGS }),
  toolchain: shape({ package_manager: STRING, unit_test_runner: STRING }),
  environments: listOf(ENVIRONMENT_SCHEMA, "id"),
  tests: TESTS_SCHEMA,
  migrations: MIGRATIONS_SCHEMA,
  ci: shape({ forge: STRING, forge_connector: STRING }),
  permissions: optional(shape({ deny: optional({ type: "list", of: { type: "string", nonEmpty: true } }) })),
  graph: optional(
    strictShape({
      setup: optional(STRING),
      install: optional(STRING),
      install_fallback: optional(STRING),
      covers: optional(STRING)
    })
  ),
  lsp: optional(strictShape({ languages: { type: "list", of: { type: "string", nonEmpty: true }, nonEmpty: true } })),
  conventions: STRINGS,
  code_roots: STRINGS,
  role_skills: { type: "map", of: STRINGS, optional: true },
  role_batch_skills: { type: "map", of: { type: "map", of: STRINGS }, optional: true },
  tracker: shape({
    name: STRING,
    issue_prefix: STRING,
    connector: STRING,
    project: { ...STRING, optional: true },
    read: STRING,
    children: STRING,
    find: STRING,
    set_state: STRING,
    create: STRING
  }),
  reports: shape({ templates: shape({ doubt: STRING }) }),
  telemetry: shape({ receiver_id: STRING, events_log: STRING })
});

// scripts/project-binding/tokens.ts
import fs from "node:fs";
import path from "node:path";
var PROJECT_SLOT_TOKEN = /\{\{project-slot:([a-z0-9-]+)\}\}/g;
var PROJECT_SLOT_LINE = /^\s*\{\{project-slot:([a-z0-9-]+)\}\}\s*$/;
var ANY_TOKEN = /\{\{[^{}]*\}\}/g;
function renderProjectTokens(text, binding, file) {
  return text.replace(PROJECT_TOKEN, (token, dottedKey) => {
    let resolved;
    try {
      resolved = resolveProjectKey(binding, dottedKey);
    } catch (error) {
      throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
    }
    if (resolved === "none") throw new Error(`${file}: {{project:${dottedKey}}} is none here: guard the line with {{project-if:${dottedKey}}}`);
    return resolved;
  });
}
function leadingWhitespace(line) {
  return line.slice(0, line.length - line.trimStart().length);
}
function indentBlock(block, indent) {
  if (indent === "") return block;
  return block.split("\n").map((line) => line === "" ? "" : `${indent}${line}`).join("\n");
}
function findUnresolvedTokens(text) {
  return text.match(ANY_TOKEN) ?? [];
}
function assertTokensResolved(text, file) {
  const tokens = findUnresolvedTokens(text);
  if (tokens.length > 0) throw new Error(`${file}: unresolved token(s) ${[...new Set(tokens)].join(", ")}`);
}
function readProjectSlot(slotsDir, name) {
  const file = path.join(slotsDir, `${name}.md`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\s+$/, "") : "";
}
function renderProjectSlots(text, slotsDir, renderSlot = (slot) => slot) {
  const read = (name) => {
    const slot = readProjectSlot(slotsDir, name);
    return slot === "" ? slot : renderSlot(slot, name);
  };
  return text.split("\n").flatMap((line) => {
    const own = line.match(PROJECT_SLOT_LINE);
    if (own !== null) {
      const slot = read(own[1]);
      return slot === "" ? [] : [slot];
    }
    return [line.replace(PROJECT_SLOT_TOKEN, (_token, name) => read(name))];
  }).join("\n");
}

// scripts/project-binding/blocks.ts
var PROJECT_BLOCK_LINE = /^\{\{project-block:(.*)\}\}$/;
var PROJECT_IF_LINE = /^(\s*)\{\{project-if:([^}]*)\}\} (.*)$/;
var PROJECT_UNLESS_LINE = /^(\s*)\{\{project-unless:([^}]*)\}\} (.*)$/;
function schemaAllowsPath(schema, segments) {
  let current = schema;
  return segments.every((segment) => {
    if (current?.fields !== void 0) {
      if (!Object.hasOwn(current.fields, segment)) return false;
      current = current.fields[segment];
      return true;
    }
    if (current?.of !== void 0) {
      current = current.of;
      return true;
    }
    return current?.type === "object";
  });
}
function isNonEmpty(value) {
  if (typeof value === "string" || Array.isArray(value)) return value.length > 0;
  if (isPlainObject(value)) return Object.keys(value).length > 0;
  return true;
}
function unknownProjectKey({ file, tokenName }, dottedKey) {
  const hint = retiredKeyHint(dottedKey);
  return new Error(`${file}: unknown project key {{${tokenName}:${dottedKey}}}${hint === void 0 ? "" : ` (${hint})`}`);
}
var DERIVED_KEYS = { test_kinds: testKinds };
function projectKeyIsFilled(guard, dottedKey) {
  const derived = DERIVED_KEYS[dottedKey];
  if (derived !== void 0) return isNonEmpty(derived(guard.binding));
  let value = guard.binding;
  for (const segment of dottedKey.split(".")) {
    const step = childOf(value, segment);
    if (!step.found) {
      const retired = retiredKeyHint(dottedKey) !== void 0;
      if (retired || !schemaAllowsPath(BINDING_SCHEMA, dottedKey.split("."))) throw unknownProjectKey(guard, dottedKey);
      return false;
    }
    value = step.child;
  }
  return value !== "none" && isNonEmpty(value);
}
function guardedLine(line, binding, file) {
  const conditional = line.match(PROJECT_IF_LINE);
  if (conditional !== null) {
    const [, indent, dottedKey, rest] = conditional;
    return { kept: projectKeyIsFilled({ binding, file, tokenName: "project-if" }, dottedKey), indent, rest };
  }
  const negated = line.match(PROJECT_UNLESS_LINE);
  if (negated !== null) {
    const [, indent, dottedKey, rest] = negated;
    return { kept: !projectKeyIsFilled({ binding, file, tokenName: "project-unless" }, dottedKey), indent, rest };
  }
  return null;
}
function conditionalLine(line, binding, file) {
  const outer = guardedLine(line, binding, file);
  if (outer === null || !outer.kept) return outer;
  const inner = conditionalLine(outer.rest, binding, file);
  return inner === null ? outer : { ...inner, indent: outer.indent };
}
function renderProjectBlocks(text, binding, blockRenderers, file) {
  return text.split("\n").flatMap((line) => {
    const conditional = conditionalLine(line, binding, file);
    if (conditional !== null) return conditional.kept ? [`${conditional.indent}${conditional.rest}`] : [];
    const match = line.trim().match(PROJECT_BLOCK_LINE);
    if (match === null) return [line];
    const name = match[1];
    if (!Object.hasOwn(blockRenderers, name)) throw new Error(`${file}: unknown project block {{project-block:${name}}}`);
    return [indentBlock(blockRenderers[name](binding), leadingWhitespace(line))];
  }).join("\n");
}
function missingKeyOf(read, token, file) {
  try {
    read();
    return [];
  } catch (error) {
    if (error instanceof MissingProjectKeyError) return [error.key];
    throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
  }
}
function keptLines(text, binding, file) {
  return text.split("\n").flatMap((line) => {
    const conditional = conditionalLine(line, binding, file);
    if (conditional === null) return [line];
    return conditional.kept ? [conditional.rest] : [];
  });
}
function findMissingProjectKeys(text, binding, file, blockRenderers = {}) {
  const lines = keptLines(text, binding, file);
  const tokenKeys = lines.flatMap((line) => [...line.matchAll(PROJECT_TOKEN)].map((match) => match[1]));
  const blockKeys = lines.flatMap((line) => {
    const name = line.trim().match(PROJECT_BLOCK_LINE)?.[1];
    return name !== void 0 && Object.hasOwn(blockRenderers, name) ? missingKeyOf(() => blockRenderers[name](binding), `{{project-block:${name}}}`, file) : [];
  });
  const keys = [...tokenKeys.flatMap((key) => missingKeyOf(() => resolveProjectKey(binding, key), `{{project:${key}}}`, file)), ...blockKeys];
  return [...new Set(keys)].map((key) => ({ file, key }));
}

// scripts/project-binding/declared-hooks.ts
var import_yaml = __toESM(require_dist(), 1);

// scripts/project-binding/load.ts
var import_yaml2 = __toESM(require_dist(), 1);
import fs2 from "node:fs";
import path2 from "node:path";

// scripts/project-binding/leftover-test-keys.ts
function unknownKey(keyPath, hintKey) {
  return bindingError(keyPath, hintedProblem("is not a known key", retiredKeyHint(hintKey))).message;
}
function environmentRecords(binding) {
  const environments = Array.isArray(binding.environments) ? binding.environments : [];
  return environments.map((environment, index) => ({
    record: isPlainObject(environment) ? environment : {},
    path: itemPath("environments", environment, index, "id")
  }));
}
function mappedTestKeys(binding) {
  return environmentRecords(binding).flatMap(
    ({ record, path: path28 }) => Object.keys(isPlainObject(record.tests) ? record.tests : {}).map(
      (key) => unknownKey(childPath(childPath(path28, "tests"), key), `environments[].tests.${key}`)
    )
  );
}
function kindProblems(kinds, environmentIds) {
  if (!Array.isArray(kinds)) return [];
  return kinds.flatMap((kind, index) => {
    if (!isPlainObject(kind)) return [];
    const path28 = itemPath("tests.kinds", kind, index, "id");
    const problems = [];
    if (kind.id === UNIT_TEST_ID) {
      problems.push(bindingError(`${path28}.id`, `\`${UNIT_TEST_ID}\` is reserved for the tests written first: rename the kind`).message);
    }
    if (!environmentIds.includes(kind.environment)) {
      problems.push(bindingError(`${path28}.environment`, `names "${kind.environment}", which no environment declares`).message);
    }
    return problems;
  });
}
function leftoverTestKeyProblems(binding) {
  const topLevel = Object.hasOwn(binding, "test_commands") ? [unknownKey("test_commands", "test_commands")] : [];
  const tests = isPlainObject(binding.tests) ? binding.tests : {};
  const environmentIds = environmentRecords(binding).map(({ record }) => record.id);
  return [...topLevel, ...mappedTestKeys(binding), ...kindProblems(tests.kinds, environmentIds)];
}

// scripts/project-binding/validate.ts
var TOML_BREAKING_SEQUENCE = "'''";
var MISSING_KEY_HINTS = {
  "environments[].ui.source": "the environment's UI source folder, e.g. `apps/web/src`; an environment with no UI drops `ui`",
  "reports.templates.doubt": "add reports.templates.doubt; see the template project.yaml"
};
var HARNESS_DOCS_FIX = "add harness.docs (path: .agent-factory/core/, read_in_full: [README.md]) to harness/project.yaml; `agent-factory update` adds it when the harness section is missing";
var TYPE_NAMES = {
  string: "a string",
  number: "a number",
  boolean: "a boolean",
  object: "a mapping",
  list: "a list",
  map: "a mapping",
  "rule-app-rank": "false or a non-negative integer (the rule-app rank)"
};
function hasType(value, type) {
  if (type === "list") return Array.isArray(value);
  if (type === "object" || type === "map") return isPlainObject(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "rule-app-rank") return value === false || typeof value === "number" && Number.isInteger(value) && value >= 0;
  return typeof value === type;
}
function valueProblem(value, schema) {
  if (!hasType(value, schema.type)) return `must be ${TYPE_NAMES[schema.type]}`;
  if (schema.nonEmpty === true && String(value).trim() === "") return "must not be empty";
  return void 0;
}
function genericPath(keyPath) {
  return keyPath.replace(/\[[^\]]*\]/g, "[]");
}
function reportUnknownKeys(value, fields, keyPath, problems) {
  const unknownKeys = Object.keys(value).filter((key) => !Object.hasOwn(fields, key)).sort();
  for (const key of unknownKeys) {
    const unknownPath = childPath(keyPath, key);
    problems.push(bindingError(unknownPath, hintedProblem("is not a known key", retiredKeyHint(genericPath(unknownPath)))).message);
  }
}
function validateFields(value, fields, at, problems) {
  if (at.strict) reportUnknownKeys(value, fields, at.keyPath, problems);
  validateDeclaredFields(value, fields, at, problems);
}
function validateDeclaredFields(value, fields, at, problems) {
  for (const [key, fieldSchema] of Object.entries(fields)) {
    const fieldPath = childPath(at.keyPath, key);
    if (key in value) validateAgainst(value[key], fieldSchema, { keyPath: fieldPath, strict: at.strict }, problems);
    else if (fieldSchema.optional !== true) {
      problems.push(bindingError(fieldPath, hintedProblem("is missing", MISSING_KEY_HINTS[genericPath(fieldPath)])).message);
    }
  }
}
function validateItems(value, schema, at, problems) {
  if (schema.type === "map") {
    for (const [key, item] of Object.entries(value)) {
      validateAgainst(item, schema.of, { keyPath: childPath(at.keyPath, key), strict: at.strict }, problems);
    }
    return;
  }
  value.forEach((item, index) => {
    validateAgainst(item, schema.of, { keyPath: itemPath(at.keyPath, item, index, schema.idKey), strict: at.strict }, problems);
  });
  if (schema.uniqueIds === true) reportRepeatedIds(value, at.keyPath, problems);
}
function reportRepeatedIds(items, keyPath, problems) {
  const ids = items.flatMap((item) => isPlainObject(item) ? [item.id] : []);
  const repeated = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  for (const id of repeated) problems.push(bindingError(keyPath, `declares the id "${id}" twice`).message);
}
function validateAgainst(value, schema, at, problems) {
  const problem = valueProblem(value, schema);
  if (problem !== void 0) {
    problems.push(bindingError(at.keyPath, problem).message);
    return;
  }
  const inside = { keyPath: at.keyPath, strict: at.strict || schema.strict === true };
  const fields = schema.variant?.(value) ?? schema.fields;
  if (fields !== void 0) validateFields(value, fields, inside, problems);
  const { of } = schema;
  if (of !== void 0) validateItems(value, { ...schema, of }, inside, problems);
}
function childEntries(value, keyPath) {
  if (Array.isArray(value)) return value.map((item, index) => [item, itemPath(keyPath, item, index, "id")]);
  if (isPlainObject(value)) return Object.entries(value).map(([key, child]) => [child, childPath(keyPath, key)]);
  return [];
}
function assertNoTomlBreakingValue(value, keyPath) {
  if (typeof value === "string" && value.includes(TOML_BREAKING_SEQUENCE)) {
    throw bindingError(keyPath, `contains ${TOML_BREAKING_SEQUENCE}, which would break a Codex TOML output`);
  }
  for (const [child, path28] of childEntries(value, keyPath)) assertNoTomlBreakingValue(child, path28);
}
function lacksHarnessDocs(binding) {
  const partial = binding;
  return partial.tests?.verification?.harness !== void 0 && partial.harness === void 0;
}
function validateProjectBinding(binding) {
  if (!isPlainObject(binding)) throw bindingError("the binding", "must be a mapping");
  const problems = [];
  validateAgainst(binding, BINDING_SCHEMA, { keyPath: "", strict: false }, problems);
  problems.push(...leftoverTestKeyProblems(binding));
  const fixes = [];
  if (lacksHarnessDocs(binding)) {
    problems.push(bindingError("harness.docs", "is missing, required when tests.verification.harness is set").message);
    fixes.push(HARNESS_DOCS_FIX);
  }
  if (problems.length > 0) {
    const error = new Error(problems.join("\n"));
    if (fixes.length > 0) error.fix = fixes.join("\n");
    throw error;
  }
  assertNoTomlBreakingValue(binding, "");
}
function holdsReference(value) {
  return typeof value === "string" && new RegExp(PROJECT_TOKEN.source).test(value);
}

// scripts/project-binding/references.ts
var LITERAL_ENVIRONMENT_FIELDS = ["id", "label", "tasks_rank"];
var LITERAL_TELEMETRY_FIELDS = ["receiver_id", "events_log"];
var LITERAL_ONLY_PROBLEM = "must be a literal value, not a {{project:\u2026}} reference: a dependency-free reader reads it";
function environmentsIn(binding) {
  const environments = Array.isArray(binding.environments) ? binding.environments : [];
  return environments.map((environment, index) => ({
    record: isPlainObject(environment) ? environment : {},
    path: itemPath("environments", environment, index, "id")
  }));
}
function literalValuesOf(binding) {
  const environments = environmentsIn(binding);
  const telemetry = isPlainObject(binding.telemetry) ? binding.telemetry : {};
  return [
    ...environments.flatMap(({ record, path: path28 }) => LITERAL_ENVIRONMENT_FIELDS.map((field) => [`${path28}.${field}`, record[field]])),
    ...environments.flatMap(
      ({ record, path: path28 }) => (Array.isArray(record.paths) ? record.paths : []).map((value, index) => [`${path28}.paths[${index}]`, value])
    ),
    ...LITERAL_TELEMETRY_FIELDS.map((field) => [`telemetry.${field}`, telemetry[field]])
  ];
}
function assertLiteralValues(binding) {
  for (const [keyPath, value] of literalValuesOf(binding)) {
    if (holdsReference(value)) throw bindingError(keyPath, LITERAL_ONLY_PROBLEM);
  }
}
function referencedText(resolution, token, dottedKey, keyPath) {
  const { binding, chain } = resolution;
  if (chain.includes(dottedKey)) throw bindingError(keyPath, `references ${token} in a cycle: ${[...chain, dottedKey].join(" \u2192 ")}`);
  let target;
  try {
    target = resolveProjectKey(binding, dottedKey);
  } catch (error) {
    throw bindingError(keyPath, `cannot resolve ${token}: ${error.message}`);
  }
  chain.push(dottedKey);
  const resolved = resolveText(resolution, target, dottedKey);
  chain.pop();
  return resolved;
}
function resolveText(resolution, text, keyPath) {
  return text.replace(PROJECT_TOKEN, (token, dottedKey) => referencedText(resolution, token, dottedKey, keyPath));
}
function resolveValue(resolution, value, keyPath) {
  if (typeof value === "string") return resolveText(resolution, value, keyPath);
  if (Array.isArray(value)) return value.map((item, index) => resolveValue(resolution, item, itemPath(keyPath, item, index, "id")));
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveValue(resolution, child, childPath(keyPath, key))]));
  }
  return value;
}
function resolveBindingReferences(binding) {
  return resolveValue({ binding, chain: [] }, binding, "");
}

// scripts/project-binding/load.ts
function parseProjectBinding(text) {
  const raw = (0, import_yaml2.parse)(text);
  if (!isPlainObject(raw)) throw bindingError("the binding", "must be a mapping");
  assertLiteralValues(raw);
  const binding = resolveBindingReferences(raw);
  validateProjectBinding(binding);
  return binding;
}
function harnessCommandWithoutTest({ harness, harness_test: test }) {
  const suffix = ` && ${test}`;
  return test !== void 0 && harness?.endsWith(suffix) ? harness.slice(0, -suffix.length) : void 0;
}
function loadProjectBinding(repoRoot) {
  const file = path2.join(repoRoot, PROJECT_BINDING_FILE);
  if (!fs2.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
  const text = fs2.readFileSync(file, "utf8");
  try {
    (0, import_yaml2.parse)(text);
  } catch (error) {
    throw new Error(`${PROJECT_BINDING_FILE}: ${error.message}`);
  }
  return parseProjectBinding(text);
}
function environmentsByTasksRank(binding) {
  return [...binding.environments].sort((first, second) => first.tasks_rank - second.tasks_rank);
}

// scripts/project-binding/migrate.ts
var import_yaml11 = __toESM(require_dist(), 1);

// scripts/project-binding/migrate-defaults.ts
var import_yaml3 = __toESM(require_dist(), 1);

// scripts/project-binding/migrate-empty-sections.ts
var import_yaml6 = __toESM(require_dist(), 1);

// scripts/project-binding/rewrite-references.ts
var import_yaml5 = __toESM(require_dist(), 1);

// scripts/project-binding/yaml-nodes.ts
var import_yaml4 = __toESM(require_dist(), 1);

// scripts/project-binding/migrate-retired-keys.ts
var import_yaml8 = __toESM(require_dist(), 1);

// scripts/project-binding/find-retired-key.ts
var import_yaml7 = __toESM(require_dist(), 1);

// scripts/project-binding/migrate-roles.ts
var import_yaml9 = __toESM(require_dist(), 1);

// scripts/project-binding/migrate-tests.ts
var import_yaml10 = __toESM(require_dist(), 1);

// scripts/build/harness-environment.ts
var HARNESS_ENVIRONMENT = {
  id: HARNESS_ENVIRONMENT_ID,
  label: "Harness",
  skills: [{ topic: "plan review of the exploration note (orchestrator only)", names: ["plan-audit"] }],
  batch: {
    green_batches: "one per coherent area",
    strategy: "Harness prose: green batches \u2192 review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `*.test.mjs` \u2192 one batch per harness area \u2192 close when a close task is left",
    parallel: "No (sequential)"
  },
  paths: HARNESS_ENVIRONMENT_PATHS,
  security_review: false,
  domain_design_paths: [],
  domain_design_skills: []
};
var LINT_FILES_PLACEHOLDER = "<file> <file> \u2026";
var HARNESS_UNIT_FILES = ["**/*.test.mjs"];
function harnessEnvironmentOf(binding) {
  if (binding.harness === void 0) return void 0;
  return { ...HARNESS_ENVIRONMENT, docs: binding.harness.docs };
}
function environmentsWithHarness(binding) {
  const { harness } = binding.tests.verification;
  const harnessEnvironment = harness === void 0 ? void 0 : harnessEnvironmentOf(binding);
  if (harness === void 0 || harnessEnvironment === void 0) return binding.environments;
  const lint = binding.ci.lint_files.replace(LINT_FILES_PLACEHOLDER, "harness scripts");
  const checks = binding.ci.lint_files === "none" ? [harness] : [harness, lint];
  const runFile = binding.environments.map(unitTestOf).find((unit) => unit !== void 0)?.run_file ?? "";
  const tests = [{ id: UNIT_TEST_ID, files: HARNESS_UNIT_FILES, run: harness, run_file: runFile }];
  return [...binding.environments, { ...harnessEnvironment, tests, checks }];
}

// scripts/build/table-cells.ts
var EMPTY_CELL = "\u2014";
var SECURITY_LENS_ON = "yes";
var CELL_ITEM_SEPARATOR = " \xB7 ";
function codeList(values, separator = ", ") {
  return values.map((value) => `\`${value}\``).join(separator);
}
function codeCell(values) {
  return values.length === 0 ? EMPTY_CELL : codeList(values, CELL_ITEM_SEPARATOR);
}
function gateOf(environment) {
  return [...new Set(gateCommands(environment))];
}
function yesNo(value) {
  return value ? "yes" : "no";
}

// scripts/build/environment-blocks.ts
var ENVIRONMENT_CONFIG_HEADER = [
  "| Env | Harness Path | Harness Docs (read in full) | Skills (by topic, loaded on demand) | Test Command | Unit files | Paths | Domain design (paths \u2192 skills) | Security lens |",
  "|-----|-------------|-------------|--------------|--------------|------------|-------|--------------|---------------|"
];
var BATCH_STRATEGIES_HEADER = [
  "The green batches of each environment are ordered steps of the entry's one `cycle` developer, after its contract and red tests and before its close work when a close task is left; `Parallel?` applies only across environments, never within one:",
  "",
  "| Env | Green batches | Strategy | Parallel? |",
  "|-----|---------|----------|-----------|"
];
var TEST_COMMANDS_HEADER = ["| Entorno | Comando |", "|---------|---------|"];
function skillsCell(skills) {
  return skills.map(({ topic, names }) => `${topic}: ${names.join(", ")}`).join(CELL_ITEM_SEPARATOR);
}
function domainDesignCell(environment) {
  if (environment.domain_design_paths.length === 0) return EMPTY_CELL;
  return `${codeList(environment.domain_design_paths)} \u2192 ${environment.domain_design_skills.join(", ")}`;
}
function securityLensCell(environment) {
  return environment.security_review ? SECURITY_LENS_ON : EMPTY_CELL;
}
function environmentConfigRow(environment) {
  const unit = unitTestOf(environment);
  const command = unit?.run === void 0 ? EMPTY_CELL : `\`${unit.run}\``;
  return `| ${environment.id} | \`${environment.docs.path}\` |${environment.docs.read_in_full.join(", ")} | ${skillsCell(environment.skills)} | ${command} | ${codeCell(unit?.files ?? [])} | ${codeList(environment.paths)} | ${domainDesignCell(environment)} | ${securityLensCell(environment)} |`;
}
function renderEnvironmentConfigBlock(binding) {
  const rows = environmentsWithHarness(binding).map(environmentConfigRow);
  return [...ENVIRONMENT_CONFIG_HEADER, ...rows].join("\n");
}
function renderUiEnvironmentsBlock(binding) {
  const ids = binding.environments.filter((environment) => environment.ui?.source !== void 0).map((environment) => environment.id);
  return ids.length === 0 ? "None in this project." : codeList(ids);
}
function bindingTextBlock(dottedKey) {
  return (binding) => resolveProjectKey(binding, dottedKey).replace(/\s+$/, "");
}
var EXPLORE_ENVIRONMENTS_HEADER = ["| Signal in the idea | Environment |", "|---|---|"];
var ENVIRONMENT_PATHS_HEADER = ["| Path prefix | Environment |", "|---|---|"];
function withoutTrailingSlash(value) {
  return value.replace(/\/$/, "");
}
function renderExploreEnvironmentsBlock(binding) {
  const rows = environmentsByTasksRank(binding).map(
    (environment) => `| ${environment.explore_signal} | ${environment.label} (\`${withoutTrailingSlash(environment.paths[0])}\`) |`
  );
  return [...EXPLORE_ENVIRONMENTS_HEADER, ...rows].join("\n");
}
function renderEnvironmentPathsBlock(binding) {
  const rows = environmentsWithHarness(binding).map((environment) => `| ${codeList(environment.paths)} | ${environment.id} |`);
  return [...ENVIRONMENT_PATHS_HEADER, ...rows].join("\n");
}
function renderBatchStrategiesBlock(binding) {
  const rows = environmentsWithHarness(binding).map(({ id, batch }) => `| ${id} | ${batch.green_batches} | ${batch.strategy} | ${batch.parallel} |`);
  return [...BATCH_STRATEGIES_HEADER, ...rows].join("\n");
}
function gateEnvironments(binding) {
  const environmentsOf = /* @__PURE__ */ new Map();
  for (const environment of environmentsWithHarness(binding)) {
    for (const command of gateOf(environment)) environmentsOf.set(command, [...environmentsOf.get(command) ?? [], environment.id]);
  }
  return [...environmentsOf];
}
function renderTestCommandsBlock(binding) {
  const rows = gateEnvironments(binding).map(([command, ids]) => `| ${ids.join(", ")} | \`${command}\` |`);
  return [...TEST_COMMANDS_HEADER, ...rows].join("\n");
}

// scripts/build/test-blocks.ts
var ENVIRONMENT_CHECKS_HEADER = [
  "| Env | Unit projects | Unit files | Unit file run | Dir | UI root | Checks |",
  "|-----|---------------|------------|---------------|-----|---------|--------|"
];
var TEST_KINDS_HEADER = [
  "| Kind | Environment | Files | Skill | Before | Checks | Run | Dir | In session | Captures | UI |",
  "|------|-------------|-------|-------|--------|--------|-----|-----|------------|----------|----|"
];
var NO_TEST_KIND = "No test kind is declared in this project.";
function renderEnvironmentChecksBlock(binding) {
  const rows = environmentsWithHarness(binding).map((environment) => {
    const unit = unitTestOf(environment);
    const unitProjects = unit?.unit_projects ?? [];
    const uiRoot = environment.ui?.source === void 0 ? EMPTY_CELL : `\`${environment.ui.source}\``;
    const fileRun = unit?.run_file ? `\`${unit.run_file}\`` : EMPTY_CELL;
    const dir = unit?.dir === void 0 ? EMPTY_CELL : `\`${unit.dir}\``;
    return `| ${environment.id} | ${unitProjects.length === 0 ? EMPTY_CELL : unitProjects.join(", ")} | ${codeCell(unit?.files ?? [])} | ${fileRun} | ${dir} | ${uiRoot} | ${codeCell(gateOf(environment))} |`;
  });
  return [...ENVIRONMENT_CHECKS_HEADER, ...rows].join("\n");
}
function testKindRow(binding, kind) {
  const dir = kind.dir === void 0 ? EMPTY_CELL : `\`${kind.dir}\``;
  const ui = binding.environments.find(({ id }) => id === kind.environment)?.ui?.source !== void 0;
  return `| ${kind.id} | ${kind.environment} | ${codeCell(kind.files)} | ${kind.skill} | ${codeCell(kind.before ?? [])} | ${codeCell(kind.checks ?? [])} | \`${kind.run_file}\` | ${dir} | ${yesNo(kind.in_session)} | ${yesNo(kind.captures)} | ${yesNo(ui)} |`;
}
function renderTestKindsBlock(binding) {
  const kinds = testKinds(binding);
  if (kinds.length === 0) return NO_TEST_KIND;
  const rows = kinds.map((kind) => testKindRow(binding, kind));
  return [...TEST_KINDS_HEADER, ...rows].join("\n");
}

// scripts/build/block-renderers.ts
var PROJECT_BLOCK_RENDERERS = {
  "environment-checks": renderEnvironmentChecksBlock,
  "test-kinds": renderTestKindsBlock,
  "environment-config": renderEnvironmentConfigBlock,
  "batch-strategies": renderBatchStrategiesBlock,
  "test-commands": renderTestCommandsBlock,
  "report-summary-template": bindingTextBlock("reports.templates.summary"),
  "report-follow-up-template": bindingTextBlock("reports.templates.follow_up"),
  "report-doubt-template": bindingTextBlock("reports.templates.doubt"),
  "explore-environments": renderExploreEnvironmentsBlock,
  "environment-paths": renderEnvironmentPathsBlock,
  "ui-environments": renderUiEnvironmentsBlock,
  "ci-local-hook-coverage": bindingTextBlock("ci.templates.local_hook_coverage")
};

// scripts/build/files.ts
import fs3 from "node:fs";
import path3 from "node:path";
function readText(absPath) {
  return fs3.readFileSync(absPath, "utf8");
}
function readDirFiles(absDir, relBase) {
  const entries = [];
  for (const name of fs3.readdirSync(absDir).sort()) {
    const abs = path3.join(absDir, name);
    const rel = path3.posix.join(relBase, name);
    if (fs3.statSync(abs).isDirectory()) {
      entries.push(...readDirFiles(abs, rel));
    } else {
      entries.push({ path: rel, content: fs3.readFileSync(abs) });
    }
  }
  return entries;
}
function markdownFilesIn(dir) {
  return fs3.existsSync(dir) ? readDirFiles(dir, "").filter((entry) => entry.path.endsWith(".md")) : [];
}
function textFile(path28, text) {
  return { path: path28, content: Buffer.from(text, "utf8") };
}

// scripts/build/project-text.ts
function renderRoleBody(body, tokens) {
  let rendered = body;
  for (const [token, value] of Object.entries(tokens)) {
    rendered = rendered.split(token).join(value);
  }
  return rendered;
}
function renderProjectText(text, binding, file, slotsDir) {
  const renderSlot = (slot, name) => renderProjectText(slot, binding, `harness/slots/${name}.md`);
  const withSlots = slotsDir === void 0 ? text : renderProjectSlots(text, slotsDir, renderSlot);
  return renderProjectTokens(renderProjectBlocks(withSlots, binding, PROJECT_BLOCK_RENDERERS, file), binding, file);
}
function renderInstructions(harnessDir, binding) {
  return renderProjectText(readText(path4.join(harnessDir, "instructions.md")), binding, "harness/instructions.md");
}
function renderRule(harnessDir, app, binding) {
  return renderProjectText(readText(path4.join(harnessDir, "rules", `${app}.md`)), binding, `harness/rules/${app}.md`);
}
function productLine(binding) {
  return `${binding.product.name}: ${binding.product.description}`;
}

// scripts/build/appendix.ts
function renderClaudeInstructionsAppendix(binding) {
  return `# CLAUDE.md

${productLine(binding)}

## Mandatory role: orchestrator

In this repository you always act as the \`orchestrator\` agent.

`;
}
function ruleAppsFromBinding(binding) {
  return binding.environments.filter((environment) => environment.rules_app !== false).sort((first, second) => Number(first.rules_app) - Number(second.rules_app)).map((environment) => environment.id);
}

// scripts/build/batch-skills.ts
import path7 from "node:path";

// scripts/build/layout.ts
import fs4 from "node:fs";
import path5 from "node:path";
var CORE_DIR_NAME = "agent-factory";
var INSTALLED_DIR = ".agent-factory";
var INSTALLED_CORE_DIR = ".agent-factory/core";
var MANIFEST_DIRS = ["bin", "core"];
var CORE_MANIFEST_FILE = ".agent-factory/core.sha256";
var PROJECT_HOOKS_DIR = path5.join("harness", "hooks");
var PROJECT_SKILLS_DIR = path5.join(".agents", "skills");
var PROJECT_SLOTS_DIR = path5.join("harness", "slots");
var PROJECT_HOOK_PATH = "$CLAUDE_PROJECT_DIR/harness/hooks";
var PROJECT_HOOKS_ORIGIN = "harness/project.yaml \u203A hooks";
var PROJECT_HOOK_EXTENSION = ".sh";
var CORE_HOOK_EXTENSION = ".mjs";
var SOURCE_HOOK_EXTENSION = ".ts";
var INSTALLED_HOOKS_DIR = ".agent-factory/bin/hooks";
var CLAUDE_SKILLS_DIR = ".claude/skills";
var CODEX_SKILLS_DIR = ".codex/skills";
var CLAUDE_MODES_DIR = ".claude/agent-modes";
var CODEX_MODES_DIR = ".codex/agent-modes";
function coreDirOf(repoRoot) {
  const installed = path5.join(repoRoot, INSTALLED_CORE_DIR);
  return fs4.existsSync(installed) ? installed : path5.join(repoRoot, CORE_DIR_NAME);
}

// scripts/build/skill-dirs.ts
import fs5 from "node:fs";
import path6 from "node:path";
function skillNamesIn(dir) {
  if (!fs5.existsSync(dir)) return [];
  return fs5.readdirSync(dir).filter((name) => fs5.existsSync(path6.join(dir, name, "SKILL.md")));
}
function skillRoots(repoRoot) {
  return [path6.join(coreDirOf(repoRoot), "skills"), path6.join(repoRoot, PROJECT_SKILLS_DIR)];
}
function findSkillDir(roots, name) {
  return [roots].flat().find((root) => fs5.existsSync(path6.join(root, name, "SKILL.md")));
}
function findSkillFile(repoRoot, name) {
  const root = findSkillDir(skillRoots(repoRoot), name);
  return root === void 0 ? path6.join(repoRoot, PROJECT_SKILLS_DIR, name, "SKILL.md") : path6.join(root, name, "SKILL.md");
}
function listGeneratedSkills(skillsRoots) {
  return [...new Set(skillsRoots.flatMap(skillNamesIn))].sort();
}

// scripts/build/batch-skills.ts
var NO_BATCH_SKILLS = "None";
var BATCH_SKILLS_TOKEN = /\{\{batch-skills:([^.{}]*)\.([^{}]*)\}\}/g;
var ROLES_FILE = ".agent-factory/core/roles.yaml";
function isSkillList(skills) {
  return Array.isArray(skills) && skills.every((name) => typeof name === "string" && name.trim() !== "");
}
function assertUsableSkill(name, { role, batch, registered, skillsSourceDirs }) {
  const owner = `${ROLES_FILE} role "${role}" batch_skills "${batch}" names skill "${name}"`;
  if (!registered.includes(name)) throw new Error(`${owner}, which is not in the role's \`skills:\``);
  if (findSkillDir(skillsSourceDirs, name) === void 0) throw new Error(`${owner} but .agents/skills/${name}/SKILL.md does not exist`);
}
function readRoleBatchSkills(role, roleConfig, skillsSourceDirs) {
  const declared = roleConfig.batch_skills ?? {};
  if (!isPlainObject(declared)) throw new Error(`${ROLES_FILE} role "${role}" \`batch_skills\` must map each batch to a list of skill names`);
  const registered = roleConfig.skills ?? [];
  const batches = {};
  for (const [batch, skills] of Object.entries(declared)) {
    if (!isSkillList(skills)) throw new Error(`${ROLES_FILE} role "${role}" batch_skills "${batch}" must be a list of skill names`);
    for (const name of skills) assertUsableSkill(name, { role, batch, registered, skillsSourceDirs });
    batches[batch] = [...skills];
  }
  return batches;
}
function readBatchSkills(neutral, skillsSourceDirs) {
  return Object.fromEntries(
    Object.entries(neutral.roles).map(([role, roleConfig]) => [role, readRoleBatchSkills(role, roleConfig, skillsSourceDirs)])
  );
}
function lineIndentBefore(text, offset) {
  const linePrefix = text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset);
  return /^[ \t]*$/.test(linePrefix) ? linePrefix : "";
}
function renderBatchSkillsTokens(text, batchSkills, skillsDir, referencedBatches) {
  return text.replace(BATCH_SKILLS_TOKEN, (token, role, batch, offset) => {
    if (!Object.hasOwn(batchSkills, role)) throw new Error(`${token} names role "${role}", which ${ROLES_FILE} does not declare`);
    if (!Object.hasOwn(batchSkills[role], batch)) {
      throw new Error(`${token} names batch "${batch}", which role "${role}" does not declare in its batch_skills`);
    }
    referencedBatches.add(`${role}.${batch}`);
    const names = batchSkills[role][batch];
    if (names.length === 0) return NO_BATCH_SKILLS;
    return names.map((name) => `\`${skillsDir}/${name}/SKILL.md\``).join(`
${lineIndentBefore(text, offset)}`);
  });
}
function assertRoleBatchesReferenced(role, batches, referencedBatches) {
  const unused = batches.find((batch) => !referencedBatches.has(`${role}.${batch}`));
  if (unused === void 0) return;
  throw new Error(`${ROLES_FILE} role "${role}" declares batch_skills "${unused}" but no source references {{batch-skills:${role}.${unused}}}`);
}
function assertBatchesReferenced(batchSkills, referencedBatches) {
  for (const [role, batches] of Object.entries(batchSkills)) assertRoleBatchesReferenced(role, Object.keys(batches), referencedBatches);
}
function batchSkillsContext(neutral, repoRoot, skillsDir) {
  return {
    skills: readBatchSkills(neutral, skillRoots(repoRoot)),
    skillsDir,
    referenced: /* @__PURE__ */ new Set(),
    slotsDir: path7.join(repoRoot, PROJECT_SLOTS_DIR)
  };
}
function renderBatchText(text, batch) {
  return renderBatchSkillsTokens(text, batch.skills, batch.skillsDir, batch.referenced);
}

// scripts/build/binding-output.ts
import path8 from "node:path";
var GENERATED_CONVENTION_PATHS = [
  `${CLAUDE_SKILLS_DIR}/`,
  `${CODEX_SKILLS_DIR}/`,
  ".claude/rules/",
  "CLAUDE.md",
  "AGENTS.md",
  "harness/project.yaml"
];
function conventionSources(binding) {
  const docs = binding.environments.filter((environment) => environment.docs.conventions !== "none").map((environment) => path8.posix.join(environment.docs.path, environment.docs.conventions));
  const designConventions = binding.design?.conventions;
  const design = designConventions === void 0 || designConventions === "none" ? [] : [path8.posix.normalize(designConventions)];
  const linters = [binding.ci.lint_config ?? "none"].flat().filter((file) => file !== "none").map((file) => path8.posix.normalize(file));
  return [...docs, ...design, ...linters, ".agents/skills/"];
}
function declaredHarnessChecks(binding) {
  const { verification } = binding.tests;
  if (verification.harness === void 0) return [];
  const checks = environmentsWithHarness(binding).at(-1)?.checks ?? [];
  const reduced = harnessCommandWithoutTest(verification);
  return reduced === void 0 ? checks : [...checks, reduced];
}
function testsOutput(binding) {
  const { tests } = binding;
  return {
    support: tests.support,
    ui_evidence_dir: tests.ui_evidence_dir,
    kinds: testKinds(binding).map((kind) => ({
      id: kind.id,
      files: kind.files,
      dir: kind.dir,
      run: kind.run_file,
      checks: kind.checks,
      in_session: kind.in_session,
      captures: kind.captures
    })),
    verification: { package_typecheck: tests.verification.package_typecheck }
  };
}
function environmentOutput(environment) {
  const unit = unitTestOf(environment);
  return {
    id: environment.id,
    paths: environment.paths,
    checks: gateOf(environment),
    unit: unit && {
      files: unit.files,
      run_file: unit.run_file,
      unit_projects: unit.unit_projects,
      dir: unit.dir,
      run: unit.dir === void 0 ? void 0 : unit.run
    }
  };
}
function buildAgentFactoryBinding(binding) {
  const output = {
    conventions: {
      sources: conventionSources(binding),
      generated: [...GENERATED_CONVENTION_PATHS, ...ruleAppsFromBinding(binding).map((app) => `apps/${app}/AGENTS.md`)]
    },
    code_roots: binding.code_roots,
    environments: binding.environments.map(environmentOutput),
    tracker: { name: binding.tracker.name },
    harness_checks: declaredHarnessChecks(binding),
    tests: testsOutput(binding),
    ci: {
      base_branch: binding.ci.base_branch,
      main_branch: binding.ci.main_branch,
      lint_files: binding.ci.lint_files,
      format_files: binding.ci.format_files
    }
  };
  return `${JSON.stringify(output, null, "	")}
`;
}

// scripts/build/claude-manifest.ts
var import_yaml14 = __toESM(require_dist(), 1);
import path17 from "node:path";

// scripts/build/hooks.ts
import fs6 from "node:fs";
import path9 from "node:path";
function coreHooksOf(repoRoot) {
  const installed = path9.join(repoRoot, INSTALLED_HOOKS_DIR);
  return fs6.existsSync(installed) ? { dir: installed, extension: CORE_HOOK_EXTENSION } : { dir: path9.join(coreDirOf(repoRoot), "hooks"), extension: SOURCE_HOOK_EXTENSION };
}
function hookNamesIn(dir, extension = PROJECT_HOOK_EXTENSION) {
  if (!fs6.existsSync(dir)) return [];
  return fs6.readdirSync(dir).filter((file) => file.endsWith(extension)).map((file) => file.slice(0, -extension.length));
}
function hookNameOf(hook) {
  return hook.trim().split(/\s+/)[0];
}
function hookFileOf(repoRoot, projectHooks, name) {
  const { dir, extension } = projectHooks.has(name) ? { dir: path9.join(repoRoot, PROJECT_HOOKS_DIR), extension: PROJECT_HOOK_EXTENSION } : coreHooksOf(repoRoot);
  const file = path9.join(dir, `${name}${extension}`);
  return fs6.existsSync(file) ? file : void 0;
}
function hookOrigin(projectHooks, name) {
  return projectHooks.has(name) ? PROJECT_HOOKS_ORIGIN : ".agent-factory/core/roles.yaml";
}
function hookFileLabel(projectHooks, name) {
  return projectHooks.has(name) ? `harness/hooks/${name}${PROJECT_HOOK_EXTENSION}` : `${INSTALLED_HOOKS_DIR}/${name}${CORE_HOOK_EXTENSION}`;
}
function hookCommand(name, claude) {
  return claude.project_hooks?.has(name) ? `${PROJECT_HOOK_PATH}/${name}${PROJECT_HOOK_EXTENSION}` : `node "${claude.hook_path}/${name}${CORE_HOOK_EXTENSION}"`;
}
function readHookList(neutral, repoRoot, key, label) {
  const hooks = neutral[key] ?? [];
  if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== "string" || name.trim() === "")) {
    throw new Error(`.agent-factory/core/roles.yaml \`${key}\` must be a list of hook names`);
  }
  for (const name of hooks) {
    if (hookFileOf(repoRoot, neutral.project_hooks, name) === void 0) {
      throw new Error(
        `${hookOrigin(neutral.project_hooks, name)} lists ${label} "${name}" but ${hookFileLabel(neutral.project_hooks, name)} does not exist`
      );
    }
  }
  return hooks;
}
var readGlobalHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_hooks", "global hook");
var readGlobalPostHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_post_hooks", "global post hook");
var readGlobalSessionHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_session_hooks", "global session hook");
var readGlobalStartHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_start_hooks", "global start hook");
var readProjectStopHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "project_stop_hooks", "stop hook");
var readGlobalHandbackHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_handback_hooks", "global handback hook");

// scripts/build/claude-agents.ts
function roleHookCommand(hook, claude, repoRoot) {
  const [name, ...args] = hook.trim().split(/\s+/);
  if (hookFileOf(repoRoot, claude.project_hooks, name) === void 0) {
    throw new Error(
      `${hookOrigin(claude.project_hooks, name)} lists role hook "${name}" but ${hookFileLabel(claude.project_hooks, name)} does not exist`
    );
  }
  return [hookCommand(name, claude), ...args].join(" ");
}
function roleFields(role, neutral, claude) {
  const roleConfig = claude.roles[role];
  const effortValue = claude.effort[neutral.effort];
  return [
    `name: ${role}`,
    `description: ${roleConfig.description}`,
    `model: ${claude.tiers[neutral.tier]}`,
    `color: ${roleConfig.color}`,
    ...roleConfig.permission_mode ? [`permissionMode: ${roleConfig.permission_mode}`] : [],
    `maxTurns: ${roleConfig.max_turns}`,
    ...effortValue !== void 0 ? [`effort: ${effortValue}`] : [],
    ...roleConfig.tools ? [`tools: ${roleConfig.tools}`] : [],
    ...roleConfig.disallowed_tools ? [`disallowedTools: ${roleConfig.disallowed_tools}`] : []
  ];
}
function buildAgentFrontmatter(role, neutral, claude, repoRoot) {
  const lines = [
    ...roleFields(role, neutral, claude),
    "hooks:",
    "  PreToolUse:",
    `    - matcher: "${claude.hook_matchers.join("|")}"`,
    "      hooks:",
    ...(neutral.hooks ?? []).flatMap((hook) => [
      "        - type: command",
      `          command: ${JSON.stringify(roleHookCommand(hook, claude, repoRoot))}`
    ])
  ];
  return `---
${lines.join("\n")}
---
`;
}

// scripts/build/claude-settings-values.ts
function readSettingsEnv(claude) {
  const env = claude.env ?? {};
  if (!isPlainObject(env) || Object.values(env).some((value) => typeof value !== "string")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `env` must be a mapping of variable names to string values");
  }
  return env;
}
function readSettingsPermissionsAllow(claude) {
  const allow = claude.permissions_allow ?? [];
  if (!Array.isArray(allow) || allow.some((rule) => typeof rule !== "string" || rule.trim() === "")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `permissions_allow` must be a list of permission rules");
  }
  return allow;
}
function readSettingsPermissionsDeny(claude) {
  const deny = claude.permissions_deny ?? [];
  if (!Array.isArray(deny) || deny.some((rule) => typeof rule !== "string" || rule.trim() === "")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `permissions_deny` must be a list of permission rules");
  }
  return deny;
}
function settingsPermissionsDeny(claude, binding) {
  const forgeRule = binding.ci.forge.toLowerCase() === "github" ? [`mcp__${binding.ci.forge_connector}__merge_pull_request`] : [];
  return [...readSettingsPermissionsDeny(claude), ...binding.permissions?.deny ?? [], ...forgeRule];
}

// scripts/build/claude-settings.ts
var SETTINGS_PLANS_DIRECTORY = ".claude/plans";
var SETTINGS_MAIN_AGENT = "orchestrator";
var SETTINGS_HANDBACK_MATCHER = "SubagentHandback";
var SETTINGS_SESSION_EVENTS = ["UserPromptSubmit", "Stop", "SubagentStart", "SubagentStop"];
var SETTINGS_START_EVENT = "SessionStart";
var SETTINGS_STOP_EVENT = "Stop";
function commandHooks(hookNames, claude) {
  return hookNames.map((hook) => ({
    type: "command",
    command: hookCommand(hook, claude)
  }));
}
function settingsHookEntry(hookNames, claude) {
  return { matcher: claude.hook_matchers[0], hooks: commandHooks(hookNames, claude) };
}
function sessionHookEvents(sessionHooks, claude) {
  if (sessionHooks.length === 0) return {};
  return Object.fromEntries(SETTINGS_SESSION_EVENTS.map((event) => [event, [{ hooks: commandHooks(sessionHooks, claude) }]]));
}
function handbackHookEntries(handbackHooks, claude) {
  if (handbackHooks.length === 0) return [];
  return [{ matcher: SETTINGS_HANDBACK_MATCHER, hooks: commandHooks(handbackHooks, claude) }];
}
function startHookEvent(startHooks, claude) {
  if (startHooks.length === 0) return {};
  return { [SETTINGS_START_EVENT]: [{ hooks: commandHooks(startHooks, claude) }] };
}
function postToolHookEvent(postToolHooks, claude) {
  if (postToolHooks.length === 0) return {};
  return { PostToolUse: [settingsHookEntry(postToolHooks, claude)] };
}
function withStopHooks(events, stopHooks, claude) {
  if (stopHooks.length === 0) return events;
  return { ...events, [SETTINGS_STOP_EVENT]: [...events[SETTINGS_STOP_EVENT] ?? [], { hooks: commandHooks(stopHooks, claude) }] };
}
function readSettingsHooks(neutral, repoRoot) {
  return {
    globalHooks: readGlobalHooks(neutral, repoRoot),
    postHooks: readGlobalPostHooks(neutral, repoRoot),
    sessionHooks: readGlobalSessionHooks(neutral, repoRoot),
    handbackHooks: readGlobalHandbackHooks(neutral, repoRoot),
    startHooks: readGlobalStartHooks(neutral, repoRoot),
    stopHooks: readProjectStopHooks(neutral, repoRoot)
  };
}
function hookEvents(neutral, repoRoot, claude) {
  const { globalHooks, postHooks, sessionHooks, handbackHooks, startHooks, stopHooks } = readSettingsHooks(neutral, repoRoot);
  const preToolHooks = [...globalHooks, ...neutral.roles[SETTINGS_MAIN_AGENT].session_hooks ?? []];
  const events = {
    PreToolUse: [settingsHookEntry(preToolHooks, claude), ...handbackHookEntries(handbackHooks, claude)],
    ...postToolHookEvent([...postHooks, ...sessionHooks], claude),
    ...sessionHookEvents(sessionHooks, claude),
    ...startHookEvent(startHooks, claude)
  };
  return withStopHooks(events, stopHooks, claude);
}
function buildSettings({ neutral, repoRoot, claude, binding }) {
  const events = hookEvents(neutral, repoRoot, claude);
  const env = readSettingsEnv(claude);
  const allow = readSettingsPermissionsAllow(claude);
  const deny = settingsPermissionsDeny(claude, binding);
  const settings = {
    plansDirectory: SETTINGS_PLANS_DIRECTORY,
    agent: SETTINGS_MAIN_AGENT,
    ...Object.keys(env).length > 0 ? { env } : {},
    ...allow.length > 0 || deny.length > 0 ? { permissions: { ...allow.length > 0 ? { allow } : {}, ...deny.length > 0 ? { deny } : {} } } : {},
    hooks: events
  };
  return `${JSON.stringify(settings, null, "	")}
`;
}

// scripts/build/roles.ts
import path10 from "node:path";
var REVIEW_PANEL_ROLES = ["reviewer", "reviewer-security", "design-reviewer", "finding-verifier"];
var AGENT_ROLES = ["orchestrator", "developer", ...REVIEW_PANEL_ROLES, "proposal-reviewer", "revert-planner", "deliverer", "verify-runner"];
var PROCESS_SKILLS = ["task", "deliver-pr", "code-review-pr", "plan-audit", "explore", "create-issue", "setup", "explore-implement"];
function coreTextDirectories(rolesDir, skillsDir, join = path10.join) {
  return [rolesDir, ...PROCESS_SKILLS.map((name) => join(skillsDir, name))];
}

// scripts/build/claude-tokens.ts
var CLAUDE_MODEL_ALIAS = /^claude-([a-z]+)-/;
var CLAUDE_EXPLORE = "Explore";
var LAUNCHED_ROLES = [...AGENT_ROLES.filter((role) => role !== "orchestrator"), "explore"];
function claudeModelAlias(neutral, claude, role) {
  const slug = claude.tiers[neutral.roles[role].tier];
  const alias = slug?.match(CLAUDE_MODEL_ALIAS)?.[1];
  if (alias === void 0)
    throw new Error(`.agent-factory/core/providers/claude.yaml maps the ${role} tier to "${slug}", which names no Agent model alias`);
  return alias;
}
function claudeLaunchModels(neutral, claude) {
  return Object.fromEntries(LAUNCHED_ROLES.map((role) => [role, claudeModelAlias(neutral, claude, role)]));
}
var claudeExploreLaunch = (exploreModel) => `an \`Agent\` call to the built-in \`${CLAUDE_EXPLORE}\` with \`model: "${exploreModel}"\` and \`run_in_background: false\`; that model is the explore role's \`roles.yaml\` tier (the built-in agent has no agent file and so no tier of its own: without that model it runs on the session model)`;
function claudeLaunchModelRule(launchModels) {
  const lines = LAUNCHED_ROLES.map((role) => `  - \`${role === "explore" ? CLAUDE_EXPLORE : role}\`: \`model: "${launchModels[role]}"\``);
  const rule = `ALWAYS pass the \`Agent\` tool's \`model\` on every sub-agent launch, set to the launched role's alias below (its \`roles.yaml\` tier mapped through \`.agent-factory/core/providers/claude.yaml\` \u203A \`tiers\`), and NEVER pass an effort override. \`${CLAUDE_EXPLORE}\` is launched with ${claudeExploreLaunch(launchModels.explore)}.`;
  return [rule, ...lines].join("\n");
}
var claudeRoleTokens = (launchModels) => ({
  "{{launch-model-rule}}": claudeLaunchModelRule(launchModels),
  "{{explore}}": CLAUDE_EXPLORE,
  "{{explore-launch}}": claudeExploreLaunch(launchModels.explore),
  "{{agents-dir}}": ".claude/agents",
  "{{skills-dir}}": CLAUDE_SKILLS_DIR,
  "{{modes-dir}}": CLAUDE_MODES_DIR,
  "{{continue-agent}}": "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
  "{{foreground-launch}}": "an `Agent` call with its role's `model` (your role body \u203A Rules) and `run_in_background: false`",
  "{{reuse-agent}}": "launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover (the report paths of the batches done, the files they changed, the Decisions that bear on its work), never a continuation: a `SendMessage` returns at once and its reply arrives only after you end your turn",
  "{{token-log}}": "Run `node .agent-factory/bin/hooks/start-otel-receiver.mjs </dev/null` as a foreground command, never with the shell tool's background option; it starts nothing when this project's receiver answers. Never pass `--no-tokens` to `init`.",
  "{{explicit-model}}": "For every sub-agent, pass its role's alias as the orchestrator's Rules list it (`.claude/agents/orchestrator.md` \u203A Rules) as the Agent tool's `model`, never the frontmatter `model` of its agent file (a full model ID, which the Agent tool does not take). State in the run output the model of each role."
});

// scripts/build/git-files.ts
var GITATTRIBUTES_BEGIN = "# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)";
var GITATTRIBUTES_END = "# END harness-generated";
function gitattributesEntries(ruleApps) {
  return [
    ".claude/agents/** linguist-generated=true",
    `${CLAUDE_MODES_DIR}/** linguist-generated=true`,
    ".claude/skills/** linguist-generated=true",
    ".claude/rules/** linguist-generated=true",
    ".claude/settings.json linguist-generated=true",
    ".agent-factory/binding.json linguist-generated=true",
    ".agent-factory/core/** linguist-generated=true",
    ".agent-factory/bin/** linguist-generated=true",
    ".agent-factory/core.sha256 linguist-generated=true",
    ".agent-factory/version linguist-generated=true",
    "CLAUDE.md linguist-generated=true",
    ".codex/agents/** linguist-generated=true",
    `${CODEX_MODES_DIR}/** linguist-generated=true`,
    ".codex/hooks/** linguist-generated=true",
    ".codex/skills/** linguist-generated=true",
    ".codex/config.toml linguist-generated=true",
    ".codex/hooks.json linguist-generated=true",
    "AGENTS.md linguist-generated=true",
    ...ruleApps.map((app) => `apps/${app}/AGENTS.md linguist-generated=true`)
  ];
}
var GITIGNORE_BEGIN = "# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)";
var GITIGNORE_END = "# END harness-generated";
var GITIGNORE_ENTRIES = [
  ".agent-factory/previous/",
  "!.agent-factory/core/",
  "!.agent-factory/core/**",
  "!.agent-factory/bin/",
  "!.agent-factory/bin/**",
  ".codex/sessions/",
  ".codex/history/",
  ".codex/history.jsonl",
  ".codex/log/",
  ".codex/logs/",
  ".codex/*.log",
  ".codex/trust.json"
];
function applyGitattributes(current, ruleApps) {
  const marker = new RegExp(`\\n?${escapeRegExp(GITATTRIBUTES_BEGIN)}[\\s\\S]*?${escapeRegExp(GITATTRIBUTES_END)}\\n?`);
  let base = current.replace(marker, "");
  if (!base.endsWith("\n")) base += "\n";
  const block = `${[GITATTRIBUTES_BEGIN, ...gitattributesEntries(ruleApps), GITATTRIBUTES_END].join("\n")}
`;
  return `${base}
${block}`;
}
function applyGitignore(current) {
  const marker = new RegExp(`\\n?${escapeRegExp(GITIGNORE_BEGIN)}[\\s\\S]*?${escapeRegExp(GITIGNORE_END)}\\n?`);
  let base = current.replace(marker, "");
  if (!base.endsWith("\n")) base += "\n";
  const block = `${[GITIGNORE_BEGIN, ...GITIGNORE_ENTRIES, GITIGNORE_END].join("\n")}
`;
  return `${base}
${block}`;
}

// scripts/run-state/files.ts
import { appendFileSync, existsSync, readFileSync } from "node:fs";

// scripts/run-state/record.ts
var RUNS = ".agent-runs";
var METRICS = `${RUNS}/metrics_none.md`;

// scripts/run-state/files.ts
var readText2 = (file) => existsSync(file) ? readFileSync(file, "utf8") : "";

// scripts/build/neutral-roles.ts
var import_yaml12 = __toESM(require_dist(), 1);
import path13 from "node:path";

// scripts/build/collisions.ts
import path11 from "node:path";
function collisionError(kind, names) {
  return new Error(`${kind} name collision: ${names.join(", ")} exists in both the core and the project
Fix: rename the project ${kind}`);
}
function sourceCollisions(repoRoot) {
  const coreDir = coreDirOf(repoRoot);
  const coreHooks = coreHooksOf(repoRoot);
  const kinds = [
    { kind: "skill", coreNames: skillNamesIn(path11.join(coreDir, "skills")), projectDir: PROJECT_SKILLS_DIR, namesIn: skillNamesIn, suffix: "" },
    {
      kind: "hook",
      coreNames: hookNamesIn(coreHooks.dir, coreHooks.extension),
      projectDir: PROJECT_HOOKS_DIR,
      namesIn: hookNamesIn,
      suffix: PROJECT_HOOK_EXTENSION
    }
  ];
  return kinds.flatMap(
    ({ kind, coreNames, projectDir, namesIn, suffix }) => namesIn(path11.join(repoRoot, projectDir)).filter((name) => coreNames.includes(name)).map((name) => ({ kind, name, path: path11.join(projectDir, `${name}${suffix}`) }))
  );
}
function assertSourceRootsDisjoint(repoRoot) {
  const collisions = sourceCollisions(repoRoot);
  if (collisions.length === 0) return;
  const { kind } = collisions[0];
  throw collisionError(
    kind,
    collisions.filter((collision) => collision.kind === kind).map((collision) => collision.name)
  );
}

// scripts/build/project-hooks.ts
function mergeHookList(core, project) {
  return core === void 0 || Array.isArray(core) ? [...core ?? [], ...project ?? []] : core;
}
function withProjectHooks(neutral, binding) {
  const declared = binding.hooks ?? {};
  const roleHooks = declared.roles ?? {};
  for (const role of Object.keys(roleHooks)) {
    if (neutral.roles[role] === void 0) throw new Error(`${PROJECT_HOOKS_ORIGIN} \u203A roles names role "${role}", which roles.yaml does not declare`);
  }
  const projectHooks = new Set(
    [...declared.global ?? [], ...declared.session_start ?? [], ...declared.stop ?? [], ...Object.values(roleHooks).flat()].map(hookNameOf)
  );
  const roles = Object.fromEntries(
    Object.entries(neutral.roles).map(([role, config]) => [role, { ...config, hooks: [...config.hooks ?? [], ...roleHooks[role] ?? []] }])
  );
  return {
    ...neutral,
    roles,
    global_hooks: mergeHookList(neutral.global_hooks, declared.global),
    global_start_hooks: mergeHookList(neutral.global_start_hooks, declared.session_start),
    project_stop_hooks: mergeHookList(neutral.global_stop_hooks, declared.stop),
    project_global_hooks: declared.global ?? [],
    project_role_hooks: roleHooks,
    core_role_hooks: Object.fromEntries(Object.entries(neutral.roles).map(([role, config]) => [role, config.hooks ?? []])),
    project_hooks: projectHooks
  };
}

// scripts/check/security-skill.ts
import fs7 from "node:fs";
import path12 from "node:path";
var SECURITY_SKILL = "security-review";
var SECURITY_SKILL_FILE = `.agents/skills/${SECURITY_SKILL}/SKILL.md`;
var SECURITY_ROLE = "reviewer-security";
function isMissingSkillLeftToCheck(name, binding) {
  return name === SECURITY_SKILL && binding.environments.some((environment) => environment.security_review);
}
function missingPlaceOf({ inRoleSkills, inEnvironmentSkills }) {
  if (!inRoleSkills) return `role_skills.${SECURITY_ROLE}`;
  if (!inEnvironmentSkills) return "the environment's `skills`";
  return void 0;
}
function findingOf(environment, { inRoleSkills, hasSkillFile }) {
  const inEnvironmentSkills = environment.skills.some(({ names }) => names.includes(SECURITY_SKILL));
  const review = `${environment.id}: security_review is true but`;
  if (!inRoleSkills && !inEnvironmentSkills) return { problem: `${review} no ${SECURITY_SKILL} skill is registered` };
  if (!hasSkillFile) return { problem: `${review} ${SECURITY_SKILL_FILE} does not exist` };
  const missingPlace = missingPlaceOf({ inRoleSkills, inEnvironmentSkills });
  if (missingPlace === void 0) return {};
  return { notice: `harness:check notice -> ${environment.id}: ${SECURITY_SKILL} is not listed in ${missingPlace}; list it there too` };
}
function findSecuritySkillFindings(projectRoot, binding) {
  const registration = {
    inRoleSkills: binding.role_skills?.[SECURITY_ROLE]?.includes(SECURITY_SKILL) === true,
    hasSkillFile: fs7.existsSync(path12.join(projectRoot, SECURITY_SKILL_FILE))
  };
  const findings = binding.environments.filter((environment) => environment.security_review).map((environment) => findingOf(environment, registration));
  return {
    problems: findings.flatMap(({ problem }) => problem ?? []),
    notices: findings.flatMap(({ notice }) => notice ?? [])
  };
}

// scripts/build/role-skills.ts
var ROLES_ORIGIN = ".agent-factory/core/roles.yaml";
var PROJECT_SKILLS_ORIGIN = "harness/project.yaml \u203A role_skills";
var PROJECT_BATCH_SKILLS_ORIGIN = "harness/project.yaml \u203A role_batch_skills";
function unionOf(...lists) {
  return [...new Set(lists.flat())];
}
function assertRoleHasSkills(names, skills, origin) {
  const unknown = [...names].find((name) => !skills.includes(name));
  if (unknown !== void 0) throw new Error(`${origin} names skill "${unknown}", which is not in the role's skills`);
}
function mergeRoleSkills(rolesYamlRole, binding, role) {
  const skills = unionOf(rolesYamlRole.skills ?? [], binding.role_skills?.[role] ?? []);
  const batchSkills = {};
  const sources = [
    [ROLES_ORIGIN, rolesYamlRole.batch_skills ?? {}],
    [PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills?.[role] ?? {}]
  ];
  for (const [origin, declared] of sources) {
    for (const [batch, names] of Object.entries(declared)) {
      assertRoleHasSkills(names, skills, `${origin} role "${role}" batch "${batch}"`);
      batchSkills[batch] = unionOf(batchSkills[batch] ?? [], names);
    }
  }
  return { skills, batchSkills };
}
function findSkillsLeftToCheck(binding, repoRoot) {
  const leftToCheck = /* @__PURE__ */ new Set();
  for (const [role, names] of Object.entries(binding.role_skills ?? {})) {
    for (const name of names) {
      if (findSkillDir(skillRoots(repoRoot), name) !== void 0) continue;
      if (!isMissingSkillLeftToCheck(name, binding)) {
        throw new Error(`${PROJECT_SKILLS_ORIGIN} role "${role}" registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
      }
      leftToCheck.add(name);
    }
  }
  return leftToCheck;
}
function assertDeclaredRoles(neutral, binding) {
  for (const [origin, declared] of [
    [PROJECT_SKILLS_ORIGIN, binding.role_skills],
    [PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills]
  ]) {
    for (const role of Object.keys(declared ?? {})) {
      if (neutral.roles[role] === void 0) throw new Error(`${origin} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
    }
  }
}
function withProjectRoleSkills(neutral, binding, repoRoot) {
  assertDeclaredRoles(neutral, binding);
  const leftToCheck = findSkillsLeftToCheck(binding, repoRoot);
  const present = (names) => names.filter((name) => !leftToCheck.has(name));
  const roles = Object.fromEntries(
    Object.entries(neutral.roles).map(([role, config]) => {
      const { skills, batchSkills } = mergeRoleSkills(config, binding, role);
      const presentBatchSkills = Object.fromEntries(Object.entries(batchSkills).map(([batch, names]) => [batch, present(names)]));
      return [role, { ...config, skills: present(skills), batch_skills: presentBatchSkills }];
    })
  );
  return { ...neutral, roles };
}

// scripts/build/neutral-roles.ts
function loadNeutralRoles(repoRoot, binding) {
  assertSourceRootsDisjoint(repoRoot);
  const core = (0, import_yaml12.parse)(readText(path13.join(coreDirOf(repoRoot), "roles.yaml")));
  return withProjectHooks(withProjectRoleSkills(core, binding, repoRoot), binding);
}

// scripts/build/project-skills-section.ts
var import_yaml13 = __toESM(require_dist(), 1);
import fs8 from "node:fs";
var PROJECT_SKILLS_HEADING = "## Project skills (load on demand)";
var PROJECT_SKILLS_INTRO = "Registered for your role in `.agent-factory/core/roles.yaml` and `harness/project.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.";
var PROJECT_SKILLS_NONE = "None registered for this role in `.agent-factory/core/roles.yaml` or `harness/project.yaml`.";
function parseFrontmatter(repoRoot, name, relPath) {
  const skillFile = findSkillFile(repoRoot, name);
  if (!fs8.existsSync(skillFile)) {
    throw new Error(`.agent-factory/core/roles.yaml registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
  }
  const frontmatter = readText(skillFile).match(/^---\n([\s\S]*?)\n---\n/);
  if (!frontmatter) throw new Error(`${relPath} has no frontmatter block`);
  try {
    return (0, import_yaml13.parse)(frontmatter[1]);
  } catch (error) {
    throw new Error(`${relPath} has invalid YAML frontmatter: ${error.message}`);
  }
}
function assertSkillMetadata(metadata, relPath) {
  for (const field of ["name", "description"]) {
    const value = metadata?.[field];
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`${relPath} frontmatter needs a non-empty \`${field}\``);
    }
  }
}
function readSkillDescription(repoRoot, name, binding) {
  const relPath = `.agents/skills/${name}/SKILL.md`;
  const metadata = parseFrontmatter(repoRoot, name, relPath);
  assertSkillMetadata(metadata, relPath);
  const description = PROCESS_SKILLS.includes(name) ? renderProjectTokens(metadata.description, binding, relPath) : metadata.description;
  return description.replace(/\s+/g, " ").trim();
}
function renderProjectSkillsSection({ repoRoot, skillsDir, binding }, skills) {
  if (skills.length === 0) return `${PROJECT_SKILLS_HEADING}

${PROJECT_SKILLS_NONE}
`;
  const lines = skills.map((name) => `- \`${name}\` \u2014 ${readSkillDescription(repoRoot, name, binding)} \u2014 \`${skillsDir}/${name}/SKILL.md\``);
  return `${PROJECT_SKILLS_HEADING}

${PROJECT_SKILLS_INTRO}

${lines.join("\n")}
`;
}
function appendProjectSkills(body, section) {
  return `${body.replace(/\s+$/, "")}

${section}`;
}

// scripts/build/render-role.ts
import fs10 from "node:fs";
import path15 from "node:path";

// scripts/build/includes.ts
import fs9 from "node:fs";
import path14 from "node:path";
var INCLUDE_LINE = /^\{\{include:(.*)\}\}$/;
var INCLUDE_NAME = /^[a-z0-9-]+$/;
function includeNameOf(line) {
  const match = line.trim().match(INCLUDE_LINE);
  return match ? match[1] : null;
}
function hasIncludeLine(text) {
  return text.split("\n").some((line) => includeNameOf(line) !== null);
}
function resolveRoleIncludes(body, readInclude) {
  return body.split("\n").map((line) => {
    const name = includeNameOf(line);
    if (name === null) return line;
    if (!INCLUDE_NAME.test(name)) throw new Error(`invalid role include name "${name}"`);
    const included = readInclude(name);
    if (hasIncludeLine(included)) throw new Error(`nested include: .agent-factory/core/roles/${name}.md contains an include line`);
    return included.replace(/^\n+/, "").replace(/\s+$/, "");
  }).join("\n");
}
function roleIncludeReader(rolesDir) {
  return (name) => {
    const file = path14.join(rolesDir, `${name}.md`);
    if (!fs9.existsSync(file)) throw new Error(`unknown include "${name}": .agent-factory/core/roles/${name}.md does not exist`);
    return fs9.readFileSync(file, "utf8");
  };
}
function readRoleBody(coreDir, role) {
  const rolesDir = path14.join(coreDir, "roles");
  return resolveRoleIncludes(fs9.readFileSync(path14.join(rolesDir, `${role}.md`), "utf8"), roleIncludeReader(rolesDir));
}

// scripts/build/render-role.ts
var MODE_SOURCES_DIR = "modes";
var INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;
function renderRole({ coreDir, binding, tokens, batch }, role) {
  const file = `.agent-factory/core/roles/${role}.md`;
  const rendered = renderBatchText(renderRoleBody(renderProjectText(readRoleBody(coreDir, role), binding, file, batch.slotsDir), tokens), batch);
  assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ""), file);
  return rendered;
}
function buildModeFiles(rendering, modesDir) {
  const sourcesDir = path15.join(rendering.coreDir, "roles", MODE_SOURCES_DIR);
  if (!fs10.existsSync(sourcesDir)) return [];
  return readDirFiles(sourcesDir, MODE_SOURCES_DIR).filter((entry) => entry.path.endsWith(".md")).map((entry) => textFile(`${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`, renderRole(rendering, entry.path.slice(0, -".md".length))));
}

// scripts/build/skill-files.ts
import path16 from "node:path";
function skillTokens(provider, roleTokens) {
  const skill = {
    "{{attribution}}": provider.attribution,
    "{{agent_name}}": provider.agent_name
  };
  return { skill, process: { ...roleTokens, ...skill } };
}
function renderSkillText(entry, name, { tokens, binding, batch }) {
  const text = entry.content.toString("utf8");
  if (!PROCESS_SKILLS.includes(name)) return renderRoleBody(text, tokens.skill);
  const rendered = renderBatchText(renderRoleBody(renderProjectText(text, binding, entry.path, batch.slotsDir), tokens.process), batch);
  assertTokensResolved(rendered, entry.path);
  return rendered;
}
function buildSkillFiles(name, rendering) {
  const sourceDir = `.agents/skills/${name}`;
  const skillsRoot = findSkillDir(rendering.skillsRoots, name);
  return readDirFiles(path16.join(skillsRoot, name), sourceDir).map(
    (entry) => textFile(`${rendering.outputDir}/${name}${entry.path.slice(sourceDir.length)}`, renderSkillText(entry, name, rendering))
  );
}
function buildAllSkillFiles(rendering) {
  return listGeneratedSkills(rendering.skillsRoots).flatMap((name) => buildSkillFiles(name, rendering));
}

// scripts/build/claude-manifest.ts
function claudeBuild(repoRoot, binding) {
  const coreDir = coreDirOf(repoRoot);
  const neutral = loadNeutralRoles(repoRoot, binding);
  const claude = {
    ...(0, import_yaml14.parse)(readText(path17.join(coreDir, "providers", "claude.yaml"))),
    project_hooks: neutral.project_hooks
  };
  const batch = batchSkillsContext(neutral, repoRoot, CLAUDE_SKILLS_DIR);
  const tokens = claudeRoleTokens(claudeLaunchModels(neutral, claude));
  return { repoRoot, neutral, claude, rendering: { coreDir, binding, tokens, batch } };
}
function agentFiles({ repoRoot, neutral, claude, rendering }) {
  const builtinRoles = claude.builtin_roles ?? [];
  const section = { repoRoot, skillsDir: CLAUDE_SKILLS_DIR, binding: rendering.binding };
  return AGENT_ROLES.filter((role) => !builtinRoles.includes(role)).map((role) => {
    const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude, repoRoot);
    const body = renderRole(rendering, role);
    const skillsSection = renderProjectSkillsSection(section, neutral.roles[role].skills ?? []);
    return textFile(`.claude/agents/${role}.md`, frontmatter + appendProjectSkills(body, skillsSection));
  });
}
function skillAndModeFiles({ repoRoot, claude, rendering }) {
  const { binding, tokens, batch } = rendering;
  const modes = buildModeFiles(rendering, CLAUDE_MODES_DIR);
  const skills = buildAllSkillFiles({
    skillsRoots: skillRoots(repoRoot),
    outputDir: CLAUDE_SKILLS_DIR,
    tokens: skillTokens(claude, tokens),
    binding,
    batch
  });
  assertBatchesReferenced(batch.skills, batch.referenced);
  return [...modes, ...skills];
}
function projectFiles({ repoRoot, neutral, claude, rendering }) {
  const { binding } = rendering;
  const harnessDir = path17.join(repoRoot, "harness");
  const ruleApps = ruleAppsFromBinding(binding);
  const rules = ruleApps.map((app) => textFile(`.claude/rules/${app}.md`, renderRule(harnessDir, app, binding)));
  const settings = textFile(".claude/settings.json", buildSettings({ neutral, repoRoot, claude, binding }));
  const instructions = textFile("CLAUDE.md", renderClaudeInstructionsAppendix(binding) + renderInstructions(harnessDir, binding));
  const attributes = applyGitattributes(readText2(path17.join(repoRoot, ".gitattributes")), ruleApps);
  return [...rules, settings, instructions, textFile(".gitattributes", attributes)];
}
function buildClaudeManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
  const build = claudeBuild(repoRoot, binding);
  return {
    files: [...agentFiles(build), ...skillAndModeFiles(build), ...projectFiles(build)],
    deletions: [".claude/commands", ".claude/hooks"],
    managedDirs: [".claude/agents", CLAUDE_MODES_DIR, ".claude/skills", ".claude/rules"]
  };
}

// scripts/build/codex-facts.ts
function sourceRootsList(binding) {
  return binding.code_roots.map((root) => `\`${root}\``).join(", ");
}
function namedConnectors(binding) {
  if (binding.tracker.connector === "none") return `\`${binding.ci.forge_connector}\``;
  return `\`${binding.tracker.connector}\` and \`${binding.ci.forge_connector}\``;
}
function perDeveloperConnectors(binding) {
  return binding.product.per_developer_connectors.join(", ");
}
function perDeveloperClause(binding) {
  return binding.product.per_developer_connectors.length === 0 ? "" : `; ${perDeveloperConnectors(binding)} is configured per developer`;
}
function connectorsNote(binding) {
  const { tracker, ci } = binding;
  const hasTracker = tracker.connector !== "none";
  const connectors = [...hasTracker ? [tracker.name] : [], ci.forge, ...binding.product.per_developer_connectors].join(", ");
  const trackerNaming = hasTracker ? `the ${tracker.name} connector \`${tracker.connector}\` and ` : "";
  const trackerIds = hasTracker ? `\`mcp__${tracker.connector}__\u2026\`, ` : "";
  return `Connect your own MCP connectors (${connectors}) in Codex \u2014 the harness declares none. Name ${trackerNaming}the ${ci.forge} connector \`${ci.forge_connector}\` so their tool ids match the skills (${trackerIds}\`mcp__${ci.forge_connector}__\u2026\`)${perDeveloperClause(binding)}.`;
}

// scripts/build/codex-appendix-reviewers.ts
function reviewPanelLensAppendix(role, binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "${role}"\` as a reviewer of the review panel. You never edit code and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`;
}
function proposalReviewerAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned with \`agent_type = "proposal-reviewer"\`. You never edit code or artifacts and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- You review the plan of an exploration note (a \`--- PROPOSAL REVIEW ---\` block in your prompt); every verification command stays forbidden.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}
function findingVerifierAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "finding-verifier"\`, once per review round, for every finding to verify. You never edit code and never run verification or anything else that executes the code: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only your report under \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`;
}
function revertPlannerAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders${binding.migrations.folder === "none" ? "" : ` under \`${binding.migrations.folder}\``}. Write with \`apply_patch\` only your report \`.agent-runs/revert_<change>.md\`: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and every verification command, \`pnpm harness:build\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`show\`/\`ls-tree\`/\`merge-base\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`;
}

// scripts/build/codex-developer-runs.ts
function sessionKindRuns(binding) {
  return testKinds(binding).filter((kind) => kind.in_session === true || kind.captures === true).map((kind) => kind.run_file);
}
function developerHarnessRunsNote(binding) {
  const { harness_build: build, harness_check: check, harness_test: test } = binding.tests.verification;
  const commands = [build, check, test].filter((command) => command !== void 0).map((command) => `\`${command}\``);
  if (commands.length === 0) return "";
  const list = commands.length === 1 ? commands[0] : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;
  const redRows = test === void 0 ? "" : `: a harness red row runs only through \`${test}\`, so that is how a harness green batch runs its red rows`;
  return ` In a batch of the \`harness\` environment you may also run ${list}${redRows}.`;
}
function allowedRunsList(forms) {
  return forms.map((form) => `\`${form}\``).join(", ");
}
function developerAllowedRuns(binding) {
  const { verification } = binding.tests;
  const unitRuns = [...new Set(unitTests(binding).map((unit) => unit.run_file))];
  const lintRuns = [binding.ci.lint_files, binding.ci.format_files].filter((command) => command !== "none");
  return allowedRunsList([...unitRuns, verification.package_typecheck, ...sessionKindRuns(binding), ...lintRuns]);
}

// scripts/build/codex-appendix-workers.ts
function orchestratorAppendix(binding) {
  return `## Platform notes (Codex)

- You run on the main thread as the orchestrator. Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` \u2208 {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} \u2014 never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch (the contract, the red unit tests, every green batch in order, then the close work), and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment. The orchestrator body's loop names each launch. Use \`"explore"\` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with \`file:line\`, never writing source or running verification. Use \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery: when it replies \`blocked\`, run its handback and spawn a new deliverer. A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator (the most write-restricted policy). Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when your role body \u203A Rules says, never any other inline chat text.
- When a high-risk developer replies \`intent -> <path>\`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with \`followup_task\`, sending \`OK\` or your correction, then \`wait_agent\` again for its \`done\`/\`blocked\` reply. Never spawn a new developer to continue a pending intent.
- There is no \`AskUserQuestion\` tool: ask the user directly in chat and wait for the answer \u2014 the chat substitute for every skill that asks the user. From the issue to the final result of \`$task\`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as \`steps/plan.md\` of the orchestrator words it.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly when the protocol calls for one. The pipeline is invoked as \`$task\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Editing goes through \`apply_patch\`, and the source-write and verification hooks apply exactly as on Claude.
- ${connectorsNote(binding)}`;
}
function developerAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "developer"\`, once per queue entry and environment, and continued with \`followup_task\` for the next launch. Write files with \`apply_patch\`. A PreToolUse hook allows only these scoped runs, each one simple command with no chaining: ${developerAllowedRuns(binding)}. Whole suites, directories, shards and package test/e2e scripts are blocked. Scoped checks are feedback for you; the orchestrator runs the full verification gate.${developerHarnessRunsNote(binding)}
- In a \`cycle\` launch (the launch file's first line is \`cycle\`), follow the cycle mode file \`${CODEX_MODES_DIR}/developer/cycle.md\`: the contract (stubs throwing \`new Error('not implemented: <Symbol>')\`), the red unit tests committed with the \`red\` op, every green batch in order with the red files never edited (a PreToolUse hook blocks the files listed in the red lock file), then the close work when a close task is left.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the orchestrator continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the orchestrator's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/developer/artifact.md\`: write with \`apply_patch\` only the exploration note \`.agent-runs/explorations/<slug>.md\` and your report under \`.agent-runs/\`, never code, tests or any other path.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}
function delivererAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "deliverer"\` to deliver a finished block. Write with \`apply_patch\` only under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it, shell writes to source (${sourceRootsList(binding)}) and every verification command; \`git add\`, \`git commit\` and \`git push\` pass.
- Run the watcher in the foreground in chunks, as your role body states: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}
function exploreAppendix() {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "explore"\` for a read-only broad-exploration step. Read with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines; never write source and never run verification (tests, typecheck, linters, builds) \u2014 PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source and every verification command. Return your findings as conclusions with \`file:line\`, and state the breadth you searched.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`;
}
function verifyRunnerAppendix(binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "verify-runner"\` to run the verification of one block. Write with \`apply_patch\` only your report under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it and shell writes to source (${sourceRootsList(binding)}); verification commands pass.
- Run every command in the foreground: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`;
}

// scripts/build/codex-appendices.ts
function renderCodexRoleAppendices(binding) {
  return {
    orchestrator: orchestratorAppendix(binding),
    developer: developerAppendix(binding),
    reviewer: reviewPanelLensAppendix("reviewer", binding),
    "proposal-reviewer": proposalReviewerAppendix(binding),
    "reviewer-security": reviewPanelLensAppendix("reviewer-security", binding),
    "design-reviewer": reviewPanelLensAppendix("design-reviewer", binding),
    "finding-verifier": findingVerifierAppendix(binding),
    "revert-planner": revertPlannerAppendix(binding),
    deliverer: delivererAppendix(binding),
    explore: exploreAppendix(),
    "verify-runner": verifyRunnerAppendix(binding)
  };
}
function renderCodexAgentsAppendix(binding) {
  return `# AGENTS.md \u2014 ${binding.product.agents_title}

${productLine(binding)}

## Agent harness \u2014 main-thread bootstrap (Codex)

You are running on the main thread, which is the **orchestrator** role. Before doing any work, read \`.codex/agents/orchestrator.md\` \u2014 it is the full orchestrator Orchestration Protocol \u2014 and follow it step by step without skipping steps.

- Record the batch plan, write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of \`$task\`, the only question in chat is the relay of the destructive-command guard's deny in an attended session. There is no \`AskUserQuestion\` tool: where a skill asks the user outside that run (for example \`explore\`), ask in chat and wait for the answer.
- Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` \u2208 {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} \u2014 never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch, and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment, \`"explore"\` for the read-only broad-exploration step before planning, \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery. Continue a developer that replied \`intent -> <path>\` with \`followup_task\` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator. Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when the orchestrator body \u203A Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to ${sourceRootsList(binding)} on the main thread. Delegate every code change to the developer.
- The repository root is \`$(git rev-parse --show-toplevel)\` (\`$CLAUDE_PROJECT_DIR\` does not exist on Codex). Skills live under \`.codex/skills/\`; the pipeline is invoked as \`$task\`.
- Each role's model and reasoning effort are fixed in \`.codex/config.toml\` and \`.codex/agents/*.toml\`. Connect your own MCP connectors and name them ${namedConnectors(binding)} so their tool ids match the skills${perDeveloperClause(binding)}.

`;
}

// scripts/build/codex-manifest.ts
var import_yaml15 = __toESM(require_dist(), 1);
import path18 from "node:path";

// scripts/build/codex-roles.ts
var CODEX_AGENT_ROLES = ["developer", ...REVIEW_PANEL_ROLES, "proposal-reviewer", "revert-planner", "deliverer", "explore", "verify-runner"];
var CODEX_MAIN_AGENT = "orchestrator";
var CODEX_SANDBOX_MODE = "workspace-write";
var CODEX_READ_ONLY_SANDBOX_MODE = "read-only";
var CODEX_READ_ONLY_ROLES = ["explore"];
var CODEX_NETWORK_ROLES = ["deliverer"];
var CODEX_AGENTS_MAX_DEPTH = 1;
var CODEX_ROLE_DESCRIPTIONS = {
  orchestrator: "Orchestrator. Reads the task, detects the environment, plans batches, delegates to developer and reviewer, and never writes code directly.",
  developer: "Develops one queue entry in one environment from the orchestrator's context digest in one cycle launch (the contract, then the red unit tests it commits, then every green batch in order without editing the red files, then the close work); also does review fix rounds, and reports to .agent-runs/.",
  reviewer: "Reviews one environment's diff of a block or pull request with three checklists: correctness and requirements; conventions, accessibility, domain and reuse; tests and stability; never edits code, never runs verification.",
  "proposal-reviewer": "Reviews the plan of one exploration note before any issue or code depends on it; never edits the note or code, never runs verification.",
  "reviewer-security": "Security reviewer of the review panel: reviews every block that touches backend, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
  "design-reviewer": "Design reviewer of the review panel: compares each close capture with its design artboard at every width of the design index and records the differences a user notices as CRITICAL Design findings, minor ones as WARNING, and every missing capture as CRITICAL; never edits code, never runs verification.",
  "finding-verifier": "Read-only verifier of one review round: takes every finding the consolidation lists for verification, assumes each is false, traces the code and records CONFIRMED, REFUTED or UNPROVEN with a file:line reason; never edits code, never runs anything.",
  "revert-planner": "Assesses how reversible the database migrations a block or pull request adds or modifies are (\u{1F7E2}/\u{1F7E1}/\u{1F534}) and writes the Rollback section, in the report language of the project, the orchestrator copies into its final result and the PR body. Launched by the orchestrator only when migration folders are added or modified. Writes only .agent-runs/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.",
  deliverer: "Delivers a block the orchestrator has finished: runs deliver-pr from the commits to a watched pull request from the orchestrator's result file, and hands back every failure that needs a code change. Writes only .agent-runs/; never edits code, tests or artifacts, never runs verification.",
  explore: "Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.",
  "verify-runner": "Runs the verification commands of the environments the orchestrator names for one block and writes per command its PASS/FAIL and output tail to .agent-runs/; replies with the report path and a short PASS/FAIL block with the first failures. Never edits code, tests or artifacts, never fixes a failure, never asks."
};

// scripts/build/codex-agents.ts
function composeRoleInstructions(body, appendix) {
  return `${body.replace(/^\n+/, "").replace(/\s+$/, "")}

${appendix}
`;
}
function tomlString(value) {
  return `"${value.split("\\").join("\\\\").split('"').join('\\"')}"`;
}
function tomlMultiline(value) {
  return `'''
${value}'''`;
}
function buildCodexConfig(neutral, codex) {
  const lines = [];
  lines.push(`model = ${tomlString(codex.tiers[neutral.roles[CODEX_MAIN_AGENT].tier])}`);
  lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[CODEX_MAIN_AGENT].effort])}`);
  lines.push("");
  lines.push("[agents]");
  lines.push(`max_depth = ${CODEX_AGENTS_MAX_DEPTH}`);
  for (const role of CODEX_AGENT_ROLES) {
    lines.push("");
    lines.push(`[agents.${role}]`);
    lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
    lines.push(`model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`);
    lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`);
    lines.push(`config_file = "./agents/${role}.toml"`);
  }
  return `${lines.join("\n")}
`;
}
function listSkillsAsAlternatives(skills) {
  const quoted = skills.map((skill) => `\`${skill}\``);
  if (quoted.length <= 1) return quoted.join("");
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}
function renderCodexAppendix(role, neutral, appendices) {
  const skills = neutral.roles[role].skills ?? [];
  return renderRoleBody(appendices[role], { "{{role-skills}}": listSkillsAsAlternatives(skills) });
}
function buildCodexRoleBody(role, { repoRoot, neutral, rendering }) {
  const body = renderRole(rendering, role);
  const section = { repoRoot, skillsDir: CODEX_SKILLS_DIR, binding: rendering.binding };
  return appendProjectSkills(body, renderProjectSkillsSection(section, neutral.roles[role].skills ?? []));
}
function orchestratorInstructions(build) {
  return composeRoleInstructions(buildCodexRoleBody(CODEX_MAIN_AGENT, build), build.appendices.orchestrator);
}
function buildCodexAgentToml(role, build) {
  const { neutral, codex, appendices } = build;
  const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
  const lines = [
    `description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`,
    `model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`,
    `model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`,
    `sandbox_mode = ${tomlString(sandboxMode)}`
  ];
  if (role !== CODEX_MAIN_AGENT) {
    const body = buildCodexRoleBody(role, build);
    const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
    lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
  }
  if (CODEX_NETWORK_ROLES.includes(role)) {
    lines.push("", "[sandbox_workspace_write]", "network_access = true");
  }
  return `${lines.join("\n")}
`;
}

// scripts/build/codex-hooks.ts
var CODEX_MAIN_ROLE = "orchestrator";
function renderCodexDispatch(globalHooks, neutral) {
  const roles = Object.fromEntries(
    Object.entries(neutral.core_role_hooks).map(([role, hooks]) => [role, role === CODEX_MAIN_ROLE ? hooks.map(hookNameOf) : hooks])
  );
  const dispatch = {
    global: globalHooks.filter((name) => !neutral.project_hooks.has(name)),
    project_global: neutral.project_global_hooks,
    roles,
    project_roles: neutral.project_role_hooks
  };
  return `${JSON.stringify(dispatch, null, "	")}
`;
}
var CODEX_DISPATCH_COMMAND = 'node "$(git rev-parse --show-toplevel)/.agent-factory/bin/hooks/codex-dispatch.mjs"';
var CODEX_DISPATCH_TIMEOUT = 30;
var CODEX_REQUIRE_END_COMMAND = 'node "$(git rev-parse --show-toplevel)/.agent-factory/bin/hooks/require-end.mjs"';
var CODEX_HOOKS_JSON = `{
	"hooks": {
		"PreToolUse": [
			{
				"matcher": "Bash",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating Bash command against harness policy"
					}
				]
			},
			{
				"matcher": "apply_patch",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating apply_patch target against harness policy"
					}
				]
			}
		],
		"Stop": [
			{
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_REQUIRE_END_COMMAND)}
					}
				]
			}
		]
	}
}
`;

// scripts/build/codex-tokens.ts
var CODEX_EXPLORE_LAUNCH = "`spawn_agent` of the `explore` agent followed by `wait_agent` on it, on its `roles.yaml` tier with no model argument";
var CODEX_ROLE_TOKENS = {
  "{{launch-model-rule}}": `NEVER pass a \`model\`, tier or effort override when launching a sub-agent: every role runs on its \`roles.yaml\` tier. The one exception is \`explore\`, launched with ${CODEX_EXPLORE_LAUNCH}.`,
  "{{explore}}": "explore",
  "{{explore-launch}}": CODEX_EXPLORE_LAUNCH,
  "{{agents-dir}}": ".codex/agents",
  "{{skills-dir}}": CODEX_SKILLS_DIR,
  "{{modes-dir}}": CODEX_MODES_DIR,
  "{{continue-agent}}": "`followup_task` addressed to that same agent",
  "{{foreground-launch}}": "`spawn_agent` followed by `wait_agent` on it",
  "{{reuse-agent}}": "continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply, sending the next template's prompt and only the digest sections that changed, never the whole digest",
  "{{token-log}}": "This run has no telemetry: start no receiver and pass `--no-tokens` to `init`, which then creates no `tokens.md` (its tokens are null with the reason `Codex`).",
  "{{explicit-model}}": "For every sub-agent, read `.claude/agents/<role>.md` from the working tree and pass its frontmatter `model` as the Agent tool's `model` (definitions registered at session start may be stale). State in the run output the model of each role."
};

// scripts/build/codex-manifest.ts
function stripFrontmatter(text) {
  if (!text.startsWith("---\n")) return text;
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return text;
  return text.slice(end + 5).replace(/^\n+/, "");
}
function codexContext(repoRoot, binding) {
  const coreDir = coreDirOf(repoRoot);
  const neutral = loadNeutralRoles(repoRoot, binding);
  const codex = (0, import_yaml15.parse)(readText(path18.join(coreDir, "providers", "codex.yaml")));
  const appendices = renderCodexRoleAppendices(binding);
  const batch = batchSkillsContext(neutral, repoRoot, CODEX_SKILLS_DIR);
  return { repoRoot, neutral, codex, appendices, rendering: { coreDir, binding, tokens: CODEX_ROLE_TOKENS, batch } };
}
function agentFiles2(build) {
  const config = textFile(".codex/config.toml", buildCodexConfig(build.neutral, build.codex));
  const agents = CODEX_AGENT_ROLES.map((role) => textFile(`.codex/agents/${role}.toml`, buildCodexAgentToml(role, build)));
  return [config, ...agents, textFile(".codex/agents/orchestrator.md", orchestratorInstructions(build))];
}
function hookFiles({ repoRoot, neutral }) {
  return [
    textFile(".codex/hooks.json", CODEX_HOOKS_JSON),
    textFile(".codex/hooks/dispatch.json", renderCodexDispatch(readGlobalHooks(neutral, repoRoot), neutral))
  ];
}
function skillFiles({ repoRoot, codex, rendering }) {
  const { binding, tokens, batch } = rendering;
  const skills = buildAllSkillFiles({
    skillsRoots: skillRoots(repoRoot),
    outputDir: CODEX_SKILLS_DIR,
    tokens: skillTokens(codex, tokens),
    binding,
    batch
  });
  assertBatchesReferenced(batch.skills, batch.referenced);
  return skills;
}
function projectFiles2({ repoRoot, rendering: { binding } }) {
  const harnessDir = path18.join(repoRoot, "harness");
  const instructions = textFile("AGENTS.md", renderCodexAgentsAppendix(binding) + renderInstructions(harnessDir, binding));
  const rules = ruleAppsFromBinding(binding).map((app) => textFile(`apps/${app}/AGENTS.md`, stripFrontmatter(renderRule(harnessDir, app, binding))));
  const gitignore = textFile(".gitignore", applyGitignore(readText2(path18.join(repoRoot, ".gitignore"))));
  return [instructions, ...rules, gitignore];
}
function buildCodexManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
  const build = codexContext(repoRoot, binding);
  const files = [
    ...agentFiles2(build),
    ...buildModeFiles(build.rendering, CODEX_MODES_DIR),
    ...hookFiles(build),
    ...skillFiles(build),
    ...projectFiles2(build)
  ];
  return {
    files,
    deletions: [],
    managedDirs: [".codex/agents", CODEX_MODES_DIR, ".codex/hooks", ".codex/skills"]
  };
}

// scripts/build/core-manifest.ts
import { createHash } from "node:crypto";
import fs11 from "node:fs";
import path19 from "node:path";
function readInstalledHashes(projectRoot) {
  const installed = path19.join(projectRoot, INSTALLED_DIR);
  const entries = MANIFEST_DIRS.filter((dir) => fs11.existsSync(path19.join(installed, dir))).flatMap((dir) => readDirFiles(path19.join(installed, dir), dir)).map((entry) => [entry.path, createHash("sha256").update(entry.content).digest("hex")]).sort(([first], [second]) => first < second ? -1 : 1);
  return new Map(entries);
}

// scripts/build/manifest.ts
import fs12 from "node:fs";
import path20 from "node:path";
function buildManifest(repoRoot) {
  const binding = loadProjectBinding(repoRoot);
  const claude = buildClaudeManifest(repoRoot, binding);
  const codex = buildCodexManifest(repoRoot, binding);
  return {
    files: [...claude.files, ...codex.files, textFile(".agent-factory/binding.json", buildAgentFactoryBinding(binding))],
    deletions: [...claude.deletions, ...codex.deletions],
    managedDirs: [...claude.managedDirs, ...codex.managedDirs]
  };
}
function fileProblems(repoRoot, file) {
  const abs = path20.join(repoRoot, file.path);
  if (!fs12.existsSync(abs)) return [`missing: ${file.path}`];
  return fs12.readFileSync(abs).equals(file.content) ? [] : [`differs: ${file.path}`];
}
function staleProblems(repoRoot, relDir, expected) {
  const absDir = path20.join(repoRoot, relDir);
  if (!fs12.existsSync(absDir)) return [];
  return readDirFiles(absDir, relDir).filter((entry) => !expected.has(entry.path)).map((entry) => `stale: ${entry.path}`);
}
function checkManifest(repoRoot, manifest) {
  const expected = new Set(manifest.files.map((file) => file.path));
  return [
    ...manifest.files.flatMap((file) => fileProblems(repoRoot, file)),
    ...manifest.deletions.filter((relDir) => fs12.existsSync(path20.join(repoRoot, relDir))).map((relDir) => `not retired: ${relDir}`),
    ...manifest.managedDirs.flatMap((relDir) => staleProblems(repoRoot, relDir, expected))
  ];
}

// scripts/build/placeholders.ts
import fs13 from "node:fs";
import path21 from "node:path";
function placeholderSources(repoRoot) {
  const coreDir = coreDirOf(repoRoot);
  const directories = [
    ...coreTextDirectories(path21.join(coreDir, "roles"), path21.join(coreDir, "skills")),
    path21.join(repoRoot, "harness", "rules"),
    path21.join(repoRoot, PROJECT_SLOTS_DIR)
  ];
  const instructions = path21.join(repoRoot, "harness", "instructions.md");
  const files = [
    ...directories.flatMap((dir) => markdownFilesIn(dir).map((entry) => path21.join(dir, entry.path))),
    ...fs13.existsSync(instructions) ? [instructions] : []
  ];
  return files.map((file) => ({ file: path21.relative(repoRoot, file).split(path21.sep).join("/"), text: fs13.readFileSync(file, "utf8") }));
}
function checkBindingPlaceholders(repoRoot, binding) {
  return placeholderSources(repoRoot).flatMap(({ file, text }) => findMissingProjectKeys(text, binding, file, PROJECT_BLOCK_RENDERERS)).map(
    ({ file, key }) => retiredKeyHint(key) === void 0 ? `${file}: cannot resolve {{project:${key}}}: add \`${key}\` to harness/project.yaml, or guard the line with {{project-if:${key}}}` : `${file}: cannot resolve {{project:${key}}}: \`${key}\` is ${retiredKeyHint(key)}`
  );
}

// scripts/check/core-layout.ts
import path22 from "node:path";
var PATH_SEPARATOR = "/";
function coreLayout(repoRoot) {
  const coreDir = path22.relative(repoRoot, coreDirOf(repoRoot)).split(path22.sep).join(PATH_SEPARATOR);
  return {
    skills: path22.posix.join(coreDir, "skills"),
    roles: path22.posix.join(coreDir, "roles"),
    providers: path22.posix.join(coreDir, "providers")
  };
}

// scripts/check/core-manifest.ts
import fs14 from "node:fs";
import path23 from "node:path";
var MANIFEST_LINE = /^([0-9a-f]{64}) {2}(.+)$/;
function readManifestHashes(manifestFile) {
  return new Map(
    fs14.readFileSync(manifestFile, "utf8").split("\n").map((line) => line.match(MANIFEST_LINE)).filter((match) => match !== null).map((match) => [match[2], match[1]])
  );
}
function listedProblem(file, hash, actual) {
  if (!actual.has(file)) return [`${INSTALLED_DIR}/${file} is missing but ${CORE_MANIFEST_FILE} lists it`];
  return actual.get(file) === hash ? [] : [`${INSTALLED_DIR}/${file} differs from ${CORE_MANIFEST_FILE}`];
}
function checkCoreManifest(projectRoot) {
  const installedDir = path23.join(projectRoot, INSTALLED_CORE_DIR);
  if (!fs14.existsSync(installedDir)) return [];
  const manifestFile = path23.join(projectRoot, CORE_MANIFEST_FILE);
  if (!fs14.existsSync(manifestFile)) return [`${CORE_MANIFEST_FILE} is missing`];
  const expected = readManifestHashes(manifestFile);
  const actual = readInstalledHashes(projectRoot);
  const unlisted = [...actual.keys()].filter((file) => !expected.has(file));
  return [
    ...[...expected].flatMap(([file, hash]) => listedProblem(file, hash, actual)),
    ...unlisted.map((file) => `${INSTALLED_DIR}/${file} is not listed in ${CORE_MANIFEST_FILE}`)
  ];
}

// scripts/check/reports.ts
import path27 from "node:path";

// scripts/check/generic-text.ts
import fs15 from "node:fs";
import path24 from "node:path";

// scripts/check/generic-terms.ts
var CORE_LAYOUT_PATHS = /* @__PURE__ */ new Set([
  "roles/",
  "skills/",
  "hooks/",
  "scripts/",
  "providers/",
  "templates/",
  "bin/",
  "docs/",
  "roles.yaml",
  "README.md",
  "package.json",
  "biome.json",
  "tsconfig.json"
]);
function isCoreLayoutPath(term) {
  return CORE_LAYOUT_PATHS.has(term.startsWith("./") ? term.slice(2) : term);
}
function isRootPath(term) {
  return term === "." || term === "./";
}
function projectTermsOf(binding) {
  const environmentTerms = binding.environments.flatMap((environment) => [...environment.paths, environment.docs.path]).filter((term) => !isCoreLayoutPath(term) && !isRootPath(term));
  return [.../* @__PURE__ */ new Set([binding.product.name, binding.tracker.issue_prefix, binding.tracker.name, ...environmentTerms])];
}
function toolchainTermsOf(binding) {
  return [binding.toolchain.package_manager, binding.toolchain.unit_test_runner];
}

// scripts/check/generic-text.ts
var YAML_EXTENSION = ".yaml";
var ASSUMED_TEST_KINDS = "integration/e2e";
function markdownFilesUnder(repoRoot, relativeDir) {
  return markdownFilesIn(path24.join(repoRoot, relativeDir)).map((entry) => path24.posix.join(relativeDir, entry.path));
}
function providerFiles(repoRoot, providersDir) {
  const dir = path24.join(repoRoot, providersDir);
  if (!fs15.existsSync(dir)) return [];
  return fs15.readdirSync(dir).filter((entry) => entry.endsWith(YAML_EXTENSION)).sort().map((entry) => path24.posix.join(providersDir, entry));
}
function genericTextFiles(repoRoot, layout) {
  const markdownFiles = coreTextDirectories(layout.roles, layout.skills, path24.posix.join).flatMap((dir) => markdownFilesUnder(repoRoot, dir));
  return [...markdownFiles, ...providerFiles(repoRoot, layout.providers)];
}
function pathTermMatcher(term) {
  const pathPattern = new RegExp(`${escapeRegExp(term.slice(0, -PATH_SEPARATOR.length))}(?![\\w-])`);
  return (line) => pathPattern.test(line);
}
function termMatcher(term, productName) {
  if (term.endsWith(PATH_SEPARATOR)) return pathTermMatcher(term);
  if (term !== productName) return (line) => line.includes(term);
  const lowerCaseTerm = term.toLowerCase();
  return (line) => line.toLowerCase().includes(lowerCaseTerm);
}
function wholeWordMatcher(term) {
  const wordPattern = new RegExp(`(?<!\\w)${escapeRegExp(term)}(?!\\w)`);
  return (line) => wordPattern.test(line);
}
function termProblems(repoRoot, file, matchers) {
  return fs15.readFileSync(path24.join(repoRoot, file), "utf8").split(/\r?\n/).flatMap(
    (line, index) => matchers.filter(({ matches }) => matches(line)).map(({ kind, term }) => `${file}:${index + 1}: names ${kind} term "${term}"`)
  );
}
function findGenericTextProblems(repoRoot, binding) {
  const layout = coreLayout(repoRoot);
  const projectMatchers = projectTermsOf(binding).map((term) => ({ kind: "project", term, matches: termMatcher(term, binding.product.name) }));
  const toolchainMatchers = toolchainTermsOf(binding).map((term) => ({ kind: "toolchain", term, matches: wholeWordMatcher(term) }));
  const testKindMatchers = [{ kind: "test kind", term: ASSUMED_TEST_KINDS, matches: wholeWordMatcher(ASSUMED_TEST_KINDS) }];
  const sharedMatchers = [...projectMatchers, ...testKindMatchers];
  return genericTextFiles(repoRoot, layout).flatMap((file) => {
    const matchers = file.startsWith(`${layout.roles}${PATH_SEPARATOR}`) ? [...sharedMatchers, ...toolchainMatchers] : sharedMatchers;
    return termProblems(repoRoot, file, matchers);
  });
}

// scripts/check/linter-exclusion.ts
import fs16 from "node:fs";
import path25 from "node:path";
var ROOT_BIOME_CONFIGS = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];
var EXCLUSION_ENTRY = /"!!?(?:\*\*\/)?\.agent-factory(?:\/\*\*)?"/;
function linterExclusionNotice(projectRoot) {
  const configFile = ROOT_BIOME_CONFIGS.find((file) => fs16.existsSync(path25.join(projectRoot, file)));
  if (configFile === void 0 || EXCLUSION_ENTRY.test(fs16.readFileSync(path25.join(projectRoot, configFile), "utf8"))) return void 0;
  return `harness:check notice -> ${configFile} does not exclude .agent-factory, and Biome 2.x stops on the templates in it: add "!.agent-factory" as the last entry of files.includes (with no files.includes: "files": { "includes": ["**", "!.agent-factory"] })`;
}

// scripts/check/skill-descriptions.ts
import fs17 from "node:fs";
import path26 from "node:path";
var SKILL_FILE = "SKILL.md";
var FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
var DESCRIPTION_KEY_LINE = /^description:/;
var QUOTED_OR_BLOCK_SCALAR_INDICATORS = ['"', "'", "|", ">"];
var INLINE_COMMENT_MARKER = /[ \t]#/;
var COMMENT_INDICATOR = "#";
var LEADING_NODE_PROPERTIES = /^(?:[!&]\S*[ \t]+)+/;
var DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE = 'description is an unquoted plain scalar containing " #"; YAML drops the rest as a comment \u2014 quote it or use a ">" block scalar';
function isIndentedOrBlank(line) {
  return line.trim() === "" || /^[ \t]/.test(line);
}
function isFullLineComment(line) {
  return line.trim().startsWith(COMMENT_INDICATOR);
}
function endsPlainScalar(line) {
  return !isIndentedOrBlank(line) || isFullLineComment(line);
}
function rawDescriptionFragments(frontmatterBlock) {
  const lines = frontmatterBlock.split(/\r?\n/);
  const keyIndex = lines.findIndex((line) => DESCRIPTION_KEY_LINE.test(line));
  if (keyIndex < 0) return [];
  const firstValue = lines[keyIndex].replace(DESCRIPTION_KEY_LINE, " ");
  const afterKey = lines.slice(keyIndex + 1);
  const continuationEnd = afterKey.findIndex(endsPlainScalar);
  const continuation = continuationEnd < 0 ? afterKey : afterKey.slice(0, continuationEnd);
  return [firstValue, ...continuation].filter((fragment) => fragment.trim() !== "");
}
function withoutNodeProperties(fragment) {
  return fragment.trim().replace(LEADING_NODE_PROPERTIES, "");
}
function isQuotedOrBlockScalar(firstFragment) {
  return QUOTED_OR_BLOCK_SCALAR_INDICATORS.includes(withoutNodeProperties(firstFragment)[0]);
}
function isDescriptionTruncatedByComment(frontmatterBlock) {
  const fragments = rawDescriptionFragments(frontmatterBlock);
  if (fragments.length === 0 || isQuotedOrBlockScalar(fragments[0])) return false;
  return fragments.some((fragment) => INLINE_COMMENT_MARKER.test(fragment));
}
function skillFileOf(skillsDir, name) {
  return path26.join(skillsDir, name, SKILL_FILE);
}
function hasTruncatedDescription(skillFile) {
  const frontmatter = fs17.readFileSync(skillFile, "utf8").match(FRONTMATTER_BLOCK);
  return frontmatter !== null && isDescriptionTruncatedByComment(frontmatter[1]);
}
function findSkillDescriptionProblems(skillsDir) {
  if (!fs17.existsSync(skillsDir)) return [];
  return fs17.readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().filter((name) => fs17.existsSync(skillFileOf(skillsDir, name)) && hasTruncatedDescription(skillFileOf(skillsDir, name))).map((name) => `${name}/${SKILL_FILE}: ${DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE}`);
}

// scripts/check/reports.ts
var SKILLS_DIR = ".agents/skills";
var SECURITY_SKILL_FIX = "Fix it by hand: create `.agents/skills/security-review/SKILL.md` from `.agent-factory/core/templates/security-review/SKILL.md` (or rename your security skill to `security-review` when it has another name), list it in `role_skills.reviewer-security` and in the environment's `skills`, or set `security_review: false`; then run the build.";
function reportProblems(problems, heading, { error }) {
  if (problems.length === 0) return false;
  error(heading);
  for (const problem of problems) error(`  - ${problem}`);
  return true;
}
function reportSecuritySkillProblems(problems, output) {
  if (!reportProblems(problems, "harness:check found environments whose security review lacks its skill:", output)) return false;
  output.error(SECURITY_SKILL_FIX);
  return true;
}
function checkSecuritySkill(repoRoot, output) {
  const { problems, notices } = findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot));
  if (reportSecuritySkillProblems(problems, output)) return false;
  for (const notice of [linterExclusionNotice(repoRoot), ...notices].filter((line) => line !== void 0)) output.log(notice);
  return true;
}
function checkSkillDescriptions(repoRoot, layout, output) {
  const problems = [layout.skills, SKILLS_DIR].flatMap((dir) => findSkillDescriptionProblems(path27.join(repoRoot, dir)));
  if (reportProblems(problems, `harness:check found skill descriptions YAML truncates under ${SKILLS_DIR}/:`, output)) return false;
  output.log(`harness:check ok -> no skill description under ${SKILLS_DIR}/ is truncated by " #"`);
  return true;
}
function checkGenericText(repoRoot, layout, output) {
  const problems = findGenericTextProblems(repoRoot, loadProjectBinding(repoRoot));
  const heading = `harness:check found project terms in generic text under ${layout.roles}/, the process skills and ${layout.providers}/, or toolchain terms under ${layout.roles}/, or the test kind term in any of them:`;
  if (reportProblems(problems, heading, output)) {
    output.error(
      "Name each project or toolchain value with a `{{project:<key>}}` token resolved from harness/project.yaml, and replace the test kind term with the project's test kinds (the `test-kinds` table)."
    );
    return false;
  }
  output.log(
    `harness:check ok -> no generic text under ${layout.roles}/, the process skills or ${layout.providers}/ names a project term, and none under ${layout.roles}/ names a toolchain term, and none of them names a test kind term`
  );
  return true;
}

// scripts/check/run-checks.ts
function checkInstalledCore(repoRoot, output) {
  const heading = `harness:check found ${INSTALLED_DIR}/ out of step with ${CORE_MANIFEST_FILE}:`;
  if (!reportProblems(checkCoreManifest(repoRoot), heading, output)) return true;
  output.error("Run `npx github:alex129/agent-factory update <the tag in .agent-factory/version>` to restore the core and the scripts.");
  return false;
}
function checkPlaceholders(repoRoot, output) {
  const unresolved = checkBindingPlaceholders(repoRoot, loadProjectBinding(repoRoot));
  return !reportProblems(unresolved, "harness:check found project keys the core text uses that harness/project.yaml lacks:", output);
}
function checkGeneratedFiles(repoRoot, output) {
  const manifest = buildManifest(repoRoot);
  const problems = checkManifest(repoRoot, manifest);
  if (reportProblems(problems, "harness:check found drift between harness/ source and generated files:", output)) {
    output.error("Run `pnpm harness:build` and commit the regenerated files.");
    reportSecuritySkillProblems(findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot)).problems, output);
    return false;
  }
  output.log(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);
  return true;
}
function runChecks(repoRoot, { log = console.log, error = console.error } = {}) {
  const layout = coreLayout(repoRoot);
  const output = { log, error };
  return checkInstalledCore(repoRoot, output) && checkPlaceholders(repoRoot, output) && checkGeneratedFiles(repoRoot, output) && checkSkillDescriptions(repoRoot, layout, output) && checkGenericText(repoRoot, layout, output) && checkSecuritySkill(repoRoot, output);
}

// scripts/check.ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!runChecks(repositoryRoot(process.cwd()))) process.exit(1);
}
