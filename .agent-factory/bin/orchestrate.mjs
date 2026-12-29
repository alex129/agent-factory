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
    function visit_(key, node, visitor, path6) {
      const ctrl = callVisitor(key, node, visitor, path6);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path6, ctrl);
        return visit_(key, ctrl, visitor, path6);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path6 = Object.freeze(path6.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path6);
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
          path6 = Object.freeze(path6.concat(node));
          const ck = visit_("key", node.key, visitor, path6);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path6);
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
    async function visitAsync_(key, node, visitor, path6) {
      const ctrl = await callVisitor(key, node, visitor, path6);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path6, ctrl);
        return visitAsync_(key, ctrl, visitor, path6);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path6 = Object.freeze(path6.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path6);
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
          path6 = Object.freeze(path6.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path6);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path6);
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
    function callVisitor(key, node, visitor, path6) {
      if (typeof visitor === "function")
        return visitor(key, node, path6);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path6);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path6);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path6);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path6);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path6);
      return void 0;
    }
    function replaceNode(key, path6, node) {
      const parent = path6[path6.length - 1];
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
    function collectionFromPath(schema, path6, value) {
      let v = value;
      for (let i = path6.length - 1; i >= 0; --i) {
        const k = path6[i];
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
    var isEmptyPath = (path6) => path6 == null || typeof path6 === "object" && !!path6[Symbol.iterator]().next().done;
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
      addIn(path6, value) {
        if (isEmptyPath(path6))
          this.add(value);
        else {
          const [key, ...rest] = path6;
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
      deleteIn(path6) {
        const [key, ...rest] = path6;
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
      getIn(path6, keepScalar) {
        const [key, ...rest] = path6;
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
      hasIn(path6) {
        const [key, ...rest] = path6;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path6, value) {
        const [key, ...rest] = path6;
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
            const next3 = text[i + 1];
            if (next3 && next3 !== " " && next3 !== "\n" && next3 !== "	")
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
    function createStringifyContext(doc, options2) {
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
      }, doc.schema.toStringOptions, options2);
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
    function stringifyCollection(collection, ctx, options2) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options2);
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
    function stringifyDocument(doc, options2) {
      const lines = [];
      let hasDirectives = options2.directives === true;
      if (options2.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options2);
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
      constructor(value, replacer, options2) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options2 === void 0 && replacer) {
          options2 = replacer;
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
        }, options2);
        this.options = opt;
        let { version } = opt;
        if (options2?._directives) {
          this.directives = options2._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options2);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options2);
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
      addIn(path6, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path6, value);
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
      createNode(value, replacer, options2) {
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
        } else if (options2 === void 0 && replacer) {
          options2 = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options2 ?? {};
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
      createPair(key, value, options2 = {}) {
        const k = this.createNode(key, null, options2);
        const v = this.createNode(value, null, options2);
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
      deleteIn(path6) {
        if (Collection.isEmptyPath(path6)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path6) : false;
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
      getIn(path6, keepScalar) {
        if (Collection.isEmptyPath(path6))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path6, keepScalar) : void 0;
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
      hasIn(path6) {
        if (Collection.isEmptyPath(path6))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path6) : false;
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
      setIn(path6, value) {
        if (Collection.isEmptyPath(path6)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path6), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path6, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options2 = {}) {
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
        if (options2.schema instanceof Object)
          this.schema = options2.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options2));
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
      toString(options2 = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options2 && (!Number.isInteger(options2.indent) || Number(options2.indent) <= 0)) {
          const s = JSON.stringify(options2.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options2);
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
    function resolveProps(tokens, { flow, indicator, next: next3, offset, onError, parentIndent, startOnNewline }) {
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
            if (!flow && (indicator !== "doc-start" || next3?.type !== "flow-collection") && token.source.includes("	")) {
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
      if (reqSpace && next3 && next3.type !== "space" && next3.type !== "newline" && next3.type !== "comma" && (next3.type !== "scalar" || next3.source !== "")) {
        onError(next3.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next3?.type === "block-map" || next3?.type === "block-seq"))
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
        const { start, key, sep: sep2, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep2?.[0],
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
          if (!keyProps.anchor && !keyProps.tag && !sep2) {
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
        const valueProps = resolveProps.resolveProps(sep2 ?? [], {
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
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep2, null, valueProps, onError);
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
        let sep2 = "";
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
                comment += sep2 + cb;
              sep2 = "";
              break;
            }
            case "newline":
              if (comment)
                sep2 += source;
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
        const { start, key, sep: sep2, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep2?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep2 && !value) {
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
        if (!isMap10 && !sep2 && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep2, null, props, onError);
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
          const valueProps = resolveProps.resolveProps(sep2 ?? [], {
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
              if (sep2)
                for (const st of sep2) {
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
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep2, null, valueProps, onError) : null;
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
      let sep2 = "";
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
          value += sep2 + indent.slice(trimIndent) + content;
          sep2 = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep2 === " ")
            sep2 = "\n";
          else if (!prevMoreIndented && sep2 === "\n")
            sep2 = "\n\n";
          value += sep2 + indent.slice(trimIndent) + content;
          sep2 = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep2 === "\n")
            value += "\n";
          else
            sep2 = "\n";
        } else {
          value += sep2 + content;
          sep2 = " ";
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
      let sep2 = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep2 === "\n")
            res += sep2;
          else
            sep2 = "\n";
        } else {
          res += sep2 + lm;
          sep2 = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep2 + (match?.[1] ?? "");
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
          let next3 = source[++i];
          const cc = escapeCodes[next3];
          if (cc)
            res += cc;
          else if (next3 === "\n") {
            next3 = source[i + 1];
            while (next3 === " " || next3 === "	")
              next3 = source[++i + 1];
          } else if (next3 === "\r" && source[i + 1] === "\n") {
            next3 = source[++i + 1];
            while (next3 === " " || next3 === "	")
              next3 = source[++i + 1];
          } else if (next3 === "x" || next3 === "u" || next3 === "U") {
            const length = next3 === "x" ? 2 : next3 === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next3 = source[i + 1];
          while (next3 === " " || next3 === "	")
            next3 = source[++i + 1];
          if (next3 !== "\n" && !(next3 === "\r" && source[i + 2] === "\n"))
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
      const { value, type, comment, range: range2 } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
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
      scalar.range = range2;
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
    function composeAlias({ options: options2 }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options2.strict, onError);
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
    function composeDoc(options2, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options2);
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
      constructor(options2 = {}) {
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
        this.directives = new directives.Directives({ version: options2.version || "1.2" });
        this.options = options2;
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
    function stringifyItem({ start, key, sep: sep2, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep2)
        for (const st of sep2)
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
    visit2.itemAtPath = (cst, path6) => {
      let item = cst;
      for (const [field, index] of path6) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit2.parentCollection = (cst, path6) => {
      const parent = visit2.itemAtPath(cst, path6.slice(0, -1));
      const field = path6[path6.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path6, item, visitor) {
      let ctrl = visitor(item, path6);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path6.concat([[field, i]])), token.items[i], visitor);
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
            ctrl = ctrl(item, path6);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path6) : ctrl;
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
        let next3 = this.next ?? "stream";
        while (next3 && (incomplete || this.hasChars(1)))
          next3 = yield* this.parseNext(next3);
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
            const next3 = this.buffer[indent + offset + 1];
            if (next3 === "\n" || !next3 && !this.atEnd)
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
      *parseNext(next3) {
        switch (next3) {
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
            const next3 = this.charAt(1);
            if (this.flowKey || isEmpty(next3) || next3 === ",") {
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
              const next3 = this.buffer[i2 + 1];
              if (!next3 && !this.atEnd)
                return this.setNext("block-scalar");
              if (next3 === "\n")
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
            const next3 = this.buffer[i + 1];
            if (isEmpty(next3) || inFlow && flowIndicatorChars.has(next3))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next3 = this.buffer[i + 1];
            if (ch === "\r") {
              if (next3 === "\n") {
                i += 1;
                ch = "\n";
                next3 = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next3 === "#" || inFlow && flowIndicatorChars.has(next3))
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
    function includesToken(list2, type) {
      for (let i = 0; i < list2.length; ++i)
        if (list2[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list2) {
      for (let i = 0; i < list2.length; ++i) {
        switch (list2[i].type) {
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
          let sep2;
          if (scalar.end) {
            sep2 = scalar.end;
            sep2.push(this.sourceToken);
            delete scalar.end;
          } else
            sep2 = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep: sep2 }]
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
                  const sep2 = it.sep;
                  sep2.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep: sep2 }]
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
              const fs2 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs2, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs2);
              } else {
                Object.assign(it, { key: fs2, sep: [] });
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
              const fs2 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs2, sep: [] });
              else if (it.sep)
                this.stack.push(fs2);
              else
                Object.assign(it, { key: fs2, sep: [] });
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
            const sep2 = fc.end.splice(1, fc.end.length);
            sep2.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep: sep2 }]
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
    function parseOptions(options2) {
      const prettyErrors = options2.prettyErrors !== false;
      const lineCounter$1 = options2.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options2 = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options2);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options2);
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
    function parseDocument3(source, options2 = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options2);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options2);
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
    function parse(src, reviver, options2) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options2 === void 0 && reviver && typeof reviver === "object") {
        options2 = reviver;
      }
      const doc = parseDocument3(src, options2);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options2));
    }
    function stringify(value, replacer, options2) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options2 === void 0 && replacer) {
        options2 = replacer;
      }
      if (typeof options2 === "string")
        options2 = options2.length;
      if (typeof options2 === "number") {
        const indent = Math.round(options2);
        options2 = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options2 ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options2);
      return new Document.Document(value, _replacer, options2).toString(options2);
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

// scripts/orchestrate.ts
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

// scripts/run-state/record.ts
var RUNS = ".agent-runs";
var METRICS = `${RUNS}/metrics_none.md`;
var REPLY_WORDS = ["done", "blocked", "intent", "APPROVED", "CHANGES_REQUESTED"];
var ENTRY_PREFIXES = { decision: "d", followup: "f", doubt: "q" };
var stamp = (now) => `${now().toISOString().slice(0, 19)}Z`;
var withNewline = (text) => text === "" || text.endsWith("\n") ? text : `${text}
`;
var launchLine = (name, attempt) => `launch ${name} ${attempt}`;
var replyLine = (report, word) => `reply ${report} ${word}`;
var acceptLine = (name) => `accept ${name}`;
var failedLine = (name) => `failed ${name}`;
var closeLine = (id, reason) => `close ${id} ${reason}`;
var entryLine = (kind, id) => `${kind} ${id}`;
var endLine = (reason) => `end ${reason}`;
var verifyLine = (kind, passed, tree, command) => `verify ${kind} ${passed ? "PASS" : "FAIL"} ${tree} ${command}`;
var verifyAcceptLine = (tree, command, file) => `verify accept ${tree} ${command} ${file}`;
var replyCommandLine = (report, record2) => `Reply: node .agent-factory/bin/run-state.mjs reply ${report} <word> --record ${record2}`;
function declaredReply(launch) {
  const declared = launch.match(/^Reply: .* reply (\S+) <word> --record (\S+)$/m);
  return declared === null ? void 0 : { report: declared[1], record: declared[2] };
}
function attemptsOf(text, name) {
  const lines = text.matchAll(new RegExp(`^launch ${name} (\\d+)$`, "gm"));
  return Math.max(0, ...[...lines].map((match) => Number(match[1])));
}
var launchPrefix = (name) => `launch ${name}`;
var lastLaunchIndex = (lines, name) => lines.findLastIndex((line) => line.startsWith(launchPrefix(`${name} `)));
function replyWordOf(text, name, report) {
  const lines = text.split("\n");
  const launched = lastLaunchIndex(lines, name);
  if (launched === -1) return void 0;
  const prefix = replyLine(report, "");
  return lines.slice(launched + 1).findLast((line) => line.startsWith(prefix))?.slice(prefix.length);
}
function hasReplyAfterLaunch(text, name, reply2) {
  const lines = text.split("\n");
  return lines.slice(lastLaunchIndex(lines, name) + 1).includes(reply2);
}
var isAccepted = (text, name) => text.split("\n").includes(acceptLine(name));
var hasVerifyAccept = (text, command, file) => text.includes(`${command} ${file}
`);
var hasAcceptedCycle = (text, suffix) => new RegExp(`^${acceptLine(`cycle${suffix}`)}(-r\\d+)?$`, "m").test(text);
function verificationMarks(text) {
  return [...text.matchAll(/^accept (\S+)_verification(\d+)$/gm)].map((match) => ({ label: match[1], number: Number(match[2]) }));
}
function gateStates(text, tree) {
  const states = /* @__PURE__ */ new Map();
  for (const line of text.split("\n")) {
    const gate = line.match(/^verify gate (PASS|FAIL) (\S+) (.+)$/);
    if (gate !== null && gate[2] === tree) {
      states.set(gate[3], gate[1]);
      continue;
    }
    const accept2 = line.match(/^verify accept (\S+) (.+) \S+$/);
    if (accept2 !== null && accept2[1] === tree && states.get(accept2[2]) === "FAIL") states.set(accept2[2], "ACCEPTED");
  }
  return states;
}
function latestCounter(text, counter) {
  const matches = [...text.matchAll(new RegExp(`^${counter} (\\d+)\\s*$`, "gm"))];
  return matches.length === 0 ? 0 : Number(matches[matches.length - 1][1]);
}
var registeredIds = (text) => [...text.matchAll(/^(?:decision|followup|doubt) ([dfq]\d+)\s*$/gm)].map((match) => match[1]);
var closedIds = (text) => [...text.matchAll(/^close ([dfq]\d+) \S+\s*$/gm)].map((match) => match[1]);
function openDoubts(text) {
  const closed = closedIds(text);
  return [...text.matchAll(/^doubt (q\d+)\s*$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}
function lastEnd(text) {
  const line = text.split("\n").filter((item) => item.startsWith("end ")).at(-1);
  return line?.split(" ")[1]?.trim();
}
var recordedBranch = (text) => text.match(/^branch (.+)$/m)?.[1].trim();
var recordedIssue = (text) => text.match(/^issue (.*)$/m)?.[1].trim();
var recordedBase = (text) => [...text.matchAll(/^base (\S+)\s*$/gm)].at(-1)?.[1];
var recordedEpic = (text) => text.match(/^epic (\S+)\s*$/m)?.[1];
var isSingleWord = (value) => /^\S+$/.test(value);
var isSafeSegment = (value) => !["", ".", ".."].includes(value) && !/[/\\]/.test(value);
var recordedHarnessVersion = (text) => text.match(/^harnessVersion (\S+)\s*$/m)?.[1];
function checkRun(text, branch) {
  const recorded = recordedBranch(text);
  if (recorded === void 0 || branch === null || recorded === branch) return null;
  return `${METRICS} belongs to branch ${recorded}, not to ${branch}`;
}

// scripts/run-state/refusal.ts
var Refusal = class extends Error {
};

// scripts/orchestrate/blocks.ts
import { existsSync as existsSync3, readFileSync as readFileSync2 } from "node:fs";
import { resolve as resolve3 } from "node:path";

// scripts/orchestrate/environments.ts
import { posix as posix2 } from "node:path";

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
    const entry2 = value.find((item) => item.id === segment);
    if (entry2 !== void 0) return { found: true, child: entry2 };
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
  const segments2 = withListForm(key).split(".");
  while (segments2.length > 0) {
    const hint = UNKNOWN_KEY_HINTS[segments2.join(".")];
    if (hint !== void 0) return hint;
    segments2.pop();
  }
  return void 0;
}

// scripts/project-binding/test-declarations.ts
import { posix } from "node:path";
var UNIT_TEST_ID = "unit";
function unitTestOf(environment2) {
  return environment2.tests.find((test) => test.id === UNIT_TEST_ID);
}
function underKindGlobs(environment2, file) {
  return environment2.tests.some((test) => test.id !== UNIT_TEST_ID && test.files.some((glob) => posix.matchesGlob(file, glob)));
}
function gateCommands(environment2) {
  const run = unitTestOf(environment2)?.run;
  return [...environment2.checks ?? [], ...run === void 0 ? [] : [run]];
}
function testKinds(binding) {
  return binding.environments.flatMap(
    (environment2) => environment2.tests.filter((test) => test.id !== UNIT_TEST_ID).map((test) => ({ ...test, environment: environment2.id }))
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
  variant: (entry2) => entry2.id === UNIT_TEST_ID ? UNIT_FIELDS : KIND_FIELDS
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

// scripts/project-binding/declared-hooks.ts
var import_yaml = __toESM(require_dist(), 1);

// scripts/project-binding/load.ts
var import_yaml2 = __toESM(require_dist(), 1);
import fs from "node:fs";
import path from "node:path";

// scripts/project-binding/leftover-test-keys.ts
function unknownKey(keyPath, hintKey) {
  return bindingError(keyPath, hintedProblem("is not a known key", retiredKeyHint(hintKey))).message;
}
function environmentRecords(binding) {
  const environments = Array.isArray(binding.environments) ? binding.environments : [];
  return environments.map((environment2, index) => ({
    record: isPlainObject(environment2) ? environment2 : {},
    path: itemPath("environments", environment2, index, "id")
  }));
}
function mappedTestKeys(binding) {
  return environmentRecords(binding).flatMap(
    ({ record: record2, path: path6 }) => Object.keys(isPlainObject(record2.tests) ? record2.tests : {}).map(
      (key) => unknownKey(childPath(childPath(path6, "tests"), key), `environments[].tests.${key}`)
    )
  );
}
function kindProblems(kinds, environmentIds) {
  if (!Array.isArray(kinds)) return [];
  return kinds.flatMap((kind, index) => {
    if (!isPlainObject(kind)) return [];
    const path6 = itemPath("tests.kinds", kind, index, "id");
    const problems = [];
    if (kind.id === UNIT_TEST_ID) {
      problems.push(bindingError(`${path6}.id`, `\`${UNIT_TEST_ID}\` is reserved for the tests written first: rename the kind`).message);
    }
    if (!environmentIds.includes(kind.environment)) {
      problems.push(bindingError(`${path6}.environment`, `names "${kind.environment}", which no environment declares`).message);
    }
    return problems;
  });
}
function leftoverTestKeyProblems(binding) {
  const topLevel = Object.hasOwn(binding, "test_commands") ? [unknownKey("test_commands", "test_commands")] : [];
  const tests = isPlainObject(binding.tests) ? binding.tests : {};
  const environmentIds = environmentRecords(binding).map(({ record: record2 }) => record2.id);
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
  for (const [child, path6] of childEntries(value, keyPath)) assertNoTomlBreakingValue(child, path6);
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
  return environments.map((environment2, index) => ({
    record: isPlainObject(environment2) ? environment2 : {},
    path: itemPath("environments", environment2, index, "id")
  }));
}
function literalValuesOf(binding) {
  const environments = environmentsIn(binding);
  const telemetry = isPlainObject(binding.telemetry) ? binding.telemetry : {};
  return [
    ...environments.flatMap(({ record: record2, path: path6 }) => LITERAL_ENVIRONMENT_FIELDS.map((field) => [`${path6}.${field}`, record2[field]])),
    ...environments.flatMap(
      ({ record: record2, path: path6 }) => (Array.isArray(record2.paths) ? record2.paths : []).map((value, index) => [`${path6}.paths[${index}]`, value])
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
  const file = path.join(repoRoot, PROJECT_BINDING_FILE);
  if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
  const text = fs.readFileSync(file, "utf8");
  try {
    (0, import_yaml2.parse)(text);
  } catch (error) {
    throw new Error(`${PROJECT_BINDING_FILE}: ${error.message}`);
  }
  return parseProjectBinding(text);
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

// scripts/orchestrate/environments.ts
var unique = (items) => [...new Set(items)];
function environmentsOf(binding) {
  const harness = binding.harness === void 0 ? [] : [{ id: HARNESS_ENVIRONMENT_ID, paths: HARNESS_ENVIRONMENT_PATHS }];
  return [...binding.environments, ...harness];
}
var environment = (run, id) => environmentsOf(run.binding).find((entry2) => entry2.id === id);
var isRoot = (path6) => [".", "./"].includes(posix2.normalize(path6));
var isUnder = (path6, file) => file === path6 || file.startsWith(path6.endsWith("/") ? path6 : `${path6}/`);
var isInRepository = (file) => !file.startsWith("/") && !file.startsWith("../");
var inPaths = (entry2, file) => entry2.paths.some((path6) => isRoot(path6) ? isInRepository(file) : isUnder(path6, file));
var claims = (entry2, file) => entry2.paths.some((path6) => !isRoot(path6) && isUnder(path6, file));
function owns(run, ids, file) {
  const claimed = environmentsOf(run.binding).some((entry2) => claims(entry2, file));
  return ids.map((id) => environment(run, id)).some((owner) => claims(owner, file) || !claimed && inPaths(owner, file));
}
var overlap = (left, right) => {
  if (isRoot(left) || isRoot(right)) return isRoot(left) && isRoot(right);
  return isUnder(left, right) || isUnder(right, left);
};
var pathsOverlap = (first, second) => first.paths.some((left) => second.paths.some((right) => overlap(left, right)));
var claimingEnvironment = (binding, file) => environmentsOf(binding).find((entry2) => claims(entry2, file))?.id;
function environmentOfFile(run, file) {
  return claimingEnvironment(run.binding, file) ?? environmentsOf(run.binding).find((entry2) => inPaths(entry2, file))?.id;
}
function outsideRuns(files) {
  return unique(files.filter((file) => file !== "" && !file.startsWith(`${RUNS}/`)));
}

// scripts/orchestrate/io.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { appendFileSync as appendFileSync2, existsSync as existsSync2, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";
import { fileURLToPath } from "node:url";

// scripts/run-state/files.ts
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, relative, resolve as resolve2, sep } from "node:path";
var metricsPath = (cwd) => join(cwd, METRICS);
var readText = (file) => existsSync(file) ? readFileSync(file, "utf8") : "";
var readMetrics = (cwd) => readText(metricsPath(cwd));
function appendRecordLines(file, lines) {
  const text = readText(file);
  appendFileSync(file, `${withNewline(text).slice(text.length)}${lines.join("\n")}
`);
}
var repositoryPath = (root, path6) => relative(root, resolve2(root, path6)).split(sep).join("/");

// scripts/run-state/git.ts
import { spawnSync } from "node:child_process";
var OUTPUT_MAX_BUFFER = 256 * 1024 * 1024;
function git(cwd, args, env = process.env) {
  return spawnSync("git", args, { cwd, env, encoding: "utf8", maxBuffer: OUTPUT_MAX_BUFFER });
}
function gitText(cwd, args) {
  const result = git(cwd, args);
  return result.status === 0 ? result.stdout.trim() : "";
}
var headSha = (cwd) => gitText(cwd, ["rev-parse", "HEAD"]) || null;
var currentBranch = (cwd) => gitText(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) || null;

// hooks/lib/protected-lock.ts
var PROTECTED_LOCK_NAME = "red-lock_protected_tests.md";

// scripts/orchestrate/paths.ts
var PLAN = `${RUNS}/plan_none.md`;
var SUMMARY = `${RUNS}/summary_none.md`;
var RESULT = `${RUNS}/result_none.md`;
var STOPPED = `${RUNS}/end_stopped.md`;
var PROTECTED_LOCK = `${RUNS}/${PROTECTED_LOCK_NAME}`;
var ENGINE = "node .agent-factory/bin/orchestrate.mjs";
var fixList = (name) => `${RUNS}/fixlist_${name}.md`;
var launchFile = (name) => `${RUNS}/launch_${name}.md`;
var answerFile = (name) => `${RUNS}/answer_${name}.md`;
var lockFile = (env) => `${RUNS}/red-lock_${env}.md`;
var digestOf = (change, env) => `${RUNS}/digest_${change}_${env}.md`;
var designIndex = (change) => `${RUNS}/design_${change}/index.md`;
var FIX_NUMBERS = `${RUNS}/fix-numbers_none.md`;

// scripts/orchestrate/io.ts
var read = (run, path6) => readText(join2(run.cwd, path6));
var has = (run, path6) => existsSync2(join2(run.cwd, path6));
function write(run, path6, text) {
  mkdirSync(dirname(join2(run.cwd, path6)), { recursive: true });
  writeFileSync(join2(run.cwd, path6), text);
}
function append(run, path6, text) {
  appendFileSync2(join2(run.cwd, path6), text);
}
function remove(run, path6) {
  rmSync(join2(run.cwd, path6), { recursive: true, force: true });
}
function runFiles(run, pattern) {
  const directory = join2(run.cwd, RUNS);
  return existsSync2(directory) ? readdirSync(directory).filter((name) => pattern.test(name)).sort().map((name) => `${RUNS}/${name}`) : [];
}
var metrics = (run) => read(run, METRICS);
var gitOut = (run, ...args) => gitText(run.cwd, args);
function tool(run, names, args) {
  const script = names.map((name) => fileURLToPath(new URL(name, run.entryUrl))).find((file) => existsSync2(file));
  if (script === void 0) return { status: 1, stdout: "", stderr: `${names[0]} not found` };
  return spawnSync2(process.execPath, [script, ...args], { cwd: run.cwd, encoding: "utf8", maxBuffer: OUTPUT_MAX_BUFFER });
}
var designReference = (run, env) => /^## Design reference\r?$/m.test(read(run, `${RUNS}/digest_none_${env}.md`));
var digested = (run, ids) => ids.filter((id) => Boolean(id) && has(run, digestOf(run.change, id)));

// scripts/orchestrate/signals.ts
var Halt = class {
  block;
  constructor(block2) {
    this.block = block2;
  }
};
var Stop = class {
  reason;
  end;
  fragments;
  failed;
  constructor(reason, end, { fragments = [], failed = null } = {}) {
    this.reason = reason;
    this.end = end;
    this.fragments = fragments;
    this.failed = failed;
  }
};

// scripts/orchestrate/blocks.ts
function modeFile(run, folder, name, label) {
  const file = resolve3(run.cwd, run.modes, "orchestrator", folder, `${name}.md`);
  if (!existsSync3(file)) throw new Refusal(`${label} ${file} is missing: run next with --modes <dir>`);
  return readFileSync2(file, "utf8");
}
var fragment = (run, name) => modeFile(run, "steps", name, "step fragment").replace(/\s+$/, "");
function template(run, name, values) {
  const text = modeFile(run, "launch", name, "launch template");
  return Object.entries(values).reduce((result, [key, value]) => result.split(`<<${key}>>`).join(value), text);
}
var thenLine = (run) => `Then: ${ENGINE} next --modes ${run.modes}${run.noPr ? " --no-pr" : ""}`;
function nextLines(run, id) {
  const epic = id === "done" ? recordedEpic(metrics(run)) : void 0;
  return epic === void 0 ? [] : [`Next: /explore-implement ${epic}${run.noPr ? " --no-pr" : ""}`];
}
function block(run, { id, title, fragments = [], notes = [], launches = [], commands = [], last = false }) {
  if (id === "done" || id === "stopped") remove(run, PROTECTED_LOCK);
  return [
    `Step: ${id} \u2014 ${title}`,
    ...fragments.map((name) => fragment(run, name)),
    ...notes,
    ...launches.map((launch) => `Launch: ${launch.role} ${launch.file}   (all in one message; the agent's prompt is \`Prompt: ${launch.file}\`)`),
    ...unique([...run.pushes, ...commands]).map((command) => `Run: ${command}`),
    ...nextLines(run, id),
    ...last ? [] : [run.follow ?? thenLine(run)]
  ].join("\n");
}
function halt(run, step) {
  throw new Halt(block(run, step));
}

// scripts/orchestrate/delivery.ts
import { posix as posix9 } from "node:path";

// scripts/captures.ts
import { existsSync as existsSync4 } from "node:fs";
import { join as join3, posix as posix3 } from "node:path";
var configured = (value) => value === void 0 || value === "none" || value === "" ? void 0 : value;
function issuesOf({ issue, entries: entries2 }) {
  const named = [issue, ...entries2.map((entry2) => entry2.id)].filter((id) => id !== void 0 && id !== "");
  return [...new Set(named)];
}
function listCaptures(cwd, { dir, issues }, selection) {
  const patterns = issues.map((issue) => `:(glob)**/${posix3.join(dir, issue)}/**/*.png`);
  if (patterns.length === 0) return [];
  const listed = git(cwd, ["ls-files", "-z", ...selection, "--", ...patterns]);
  if (listed.status !== 0) throw new Error(`cannot list the captures: ${listed.stderr.trim()}`);
  const files = listed.stdout.split("\0").filter((file) => file !== "" && existsSync4(join3(cwd, file)));
  return [...new Set(files)].sort();
}

// scripts/orchestrate/final-run.ts
import { posix as posix8 } from "node:path";

// scripts/orchestrate/commits.ts
import { mkdirSync as mkdirSync7, rmSync as rmSync5 } from "node:fs";
import { dirname as dirname3, join as join15 } from "node:path";

// hooks/lib/run-record.ts
import { existsSync as existsSync5, readFileSync as readFileSync3 } from "node:fs";
import { join as join4 } from "node:path";
var METRICS_FILE = ".agent-runs/metrics_none.md";
var CONVENTIONS_LINE = /^conventions (.*)$/gm;
var ISSUE_LINE = /^issue (.*)$/m;
var stripSlash = (path6) => path6.replace(/\/+$/, "");
function recordedConventions(text) {
  const line = [...text.matchAll(CONVENTIONS_LINE)].at(-1)?.[1] ?? "";
  return line.split(",").map((entry2) => entry2.trim()).filter(isNonEmptyString);
}
function runRecord(root) {
  const file = join4(root, METRICS_FILE);
  const text = existsSync5(file) ? readFileSync3(file, "utf8") : "";
  return {
    issue: ISSUE_LINE.exec(text)?.[1]?.trim(),
    allowed: recordedConventions(text).map(stripSlash)
  };
}

// scripts/orchestrate/launches.ts
import { mkdirSync as mkdirSync6, statSync as statSync2 } from "node:fs";
import { dirname as dirname2, join as join14 } from "node:path";

// scripts/run-state/main.ts
import { existsSync as existsSync12, mkdirSync as mkdirSync5 } from "node:fs";
import { join as join13 } from "node:path";

// scripts/run-state/archive.ts
import { existsSync as existsSync6, mkdirSync as mkdirSync2, readdirSync as readdirSync2, renameSync, rmdirSync, rmSync as rmSync2 } from "node:fs";
import { join as join5 } from "node:path";
var DONE = "done";
var KEPT = ["explorations", DONE];
function checkIssueSegment(issue) {
  if (!isSafeSegment(issue)) throw new Refusal(`issue "${issue}" cannot name a folder of ${RUNS}/${DONE}/`);
}
function recordedArchive(cwd) {
  if (!existsSync6(metricsPath(cwd))) return null;
  const issue = recordedIssue(readMetrics(cwd)) ?? "none";
  checkIssueSegment(issue);
  return issue;
}
function moveEntries(from, to, names) {
  for (const name of names) {
    rmSync2(join5(to, name), { recursive: true, force: true });
    renameSync(join5(from, name), join5(to, name));
  }
}
function archiveRun(cwd, issue) {
  const directory = join5(cwd, RUNS);
  const target = join5(directory, DONE, issue);
  rmSync2(target, { recursive: true, force: true });
  mkdirSync2(target, { recursive: true });
  moveEntries(
    directory,
    target,
    readdirSync2(directory).filter((name) => !KEPT.includes(name))
  );
}
function restore([issue = ""], { cwd }) {
  checkIssueSegment(issue);
  const directory = join5(cwd, RUNS);
  const source = join5(directory, DONE, issue);
  if (!existsSync6(source)) throw new Refusal(`no archive of issue ${issue} in ${RUNS}/${DONE}/`);
  const current = recordedArchive(cwd);
  if (current === issue) throw new Refusal(`the current run record already is issue ${issue}`);
  if (current !== null) archiveRun(cwd, current);
  moveEntries(source, directory, readdirSync2(source));
  rmdirSync(source);
  return { code: 0, stdout: `restored ${issue}
`, stderr: "" };
}

// scripts/run-state/end-rule.ts
var END_REASONS = ["approved", "stalled", "needs-decision", "early"];
var EARLY_FAILURES_MIN = 2;
var ROUND_END = /^round \d+ (first|fix) end /m;
var END_RUN = /^accept end_run\d+$/;
function reviewedEndRule(text, reason) {
  const doubts = openDoubts(text).length;
  if (reason === "approved" && doubts > 0) return `end approved with ${doubts} open Doubts: write end=needs-decision`;
  return null;
}
function endRule(text, reason) {
  if (!END_REASONS.includes(reason)) return `end reason "${reason}" is not one of ${END_REASONS.join("|")}`;
  if (ROUND_END.test(text)) return reviewedEndRule(text, reason);
  if (reason !== "early") return `end ${reason} needs a "round N first|fix end" line in metrics_none.md: run the review panel first`;
  if (!/^implement start /m.test(text) || /^failed /m.test(text)) return null;
  if (latestCounter(text, "verificationFailures") >= EARLY_FAILURES_MIN) return null;
  return 'end early after implement start needs verificationFailures of 2 or a "round N first|fix end" line in metrics_none.md';
}
function checkEnd(text) {
  const reason = lastEnd(text);
  return reason === void 0 ? null : endRule(text, reason);
}
function sinceLastEndRun(text) {
  const lines = text.split("\n");
  return lines.slice(lines.findLastIndex((line) => END_RUN.test(line)) + 1).join("\n");
}
function verificationRule(text, tree) {
  const states = gateStates(sinceLastEndRun(text), tree);
  if (states.size === 0)
    return "end approved needs a verified green: no gate verification ran on the current code, run step 7.5 through run-state verify gate";
  const red3 = [...states].find(([, status2]) => status2 === "FAIL");
  return red3 === void 0 ? null : `end approved needs a verified green: the latest gate verification of "${red3[0]}" failed on the current code`;
}

// scripts/run-state/entry.ts
import { mkdirSync as mkdirSync3, readdirSync as readdirSync3, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join6 } from "node:path";
function nextId(cwd, prefix) {
  const files = readdirSync3(join6(cwd, RUNS)).map((name) => name.match(/^entry_(.+)\.md$/)?.[1]);
  const numbers = [...registeredIds(readMetrics(cwd)), ...files].filter((id) => id?.startsWith(prefix) === true && /^\d+$/.test(id.slice(1))).map((id) => Number(id.slice(1)));
  return `${prefix}${Math.max(0, ...numbers) + 1}`;
}
function entry(args, { cwd, input }) {
  const [kind] = args;
  if (args.length !== 1 || !Object.hasOwn(ENTRY_PREFIXES, kind) || !input?.trim()) {
    throw new Refusal("entry needs <decision|followup|doubt> and the text on stdin");
  }
  mkdirSync3(join6(cwd, RUNS), { recursive: true });
  const id = nextId(cwd, ENTRY_PREFIXES[kind]);
  writeFileSync2(join6(cwd, RUNS, `entry_${id}.md`), `${input.replace(/\n+$/, "")}
`);
  appendRecordLines(metricsPath(cwd), [entryLine(kind, id)]);
  return { code: 0, stdout: `${id}
`, stderr: "" };
}

// scripts/run-state/init.ts
import { mkdirSync as mkdirSync4, readdirSync as readdirSync4, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join7 } from "node:path";
var IDENTITY_KEYS = ["issue", "change", "lane", "size", "environments", "context", "harnessVersion", "conventions", "base", "epic"];
var IDENTITY_FIXED = { change: "none", lane: "issue" };
var FLAGS = ["--no-tokens", "--resume"];
var WORD_KEYS = ["base", "epic"];
function identityValues(args) {
  const values = { ...IDENTITY_FIXED };
  for (const arg of args.filter((item) => !FLAGS.includes(item))) {
    const separator = arg.indexOf("=");
    const key = separator === -1 ? "" : arg.slice(0, separator);
    if (!IDENTITY_KEYS.includes(key) || key in IDENTITY_FIXED) throw new Refusal(`unknown init argument "${arg}"`);
    values[key] = arg.slice(separator + 1);
    if (WORD_KEYS.includes(key) && !isSingleWord(values[key])) throw new Refusal(`init argument "${arg}" needs a value with no whitespace`);
  }
  if (values.issue !== void 0) checkIssueSegment(values.issue);
  return values;
}
function removeEntries(directory) {
  for (const file of readdirSync4(directory).filter((name) => /^entry_.+\.md$/.test(name))) rmSync3(join7(directory, file));
}
function clearEarlierRun(cwd) {
  const earlier = recordedArchive(cwd);
  if (earlier === null) removeEntries(join7(cwd, RUNS));
  else archiveRun(cwd, earlier);
}
function init(args, { cwd, now }) {
  const resume = args.includes("--resume");
  const values = identityValues(args);
  const lines = IDENTITY_KEYS.filter((key) => values[key] !== void 0).map((key) => `${key} ${values[key]}`);
  const branch = currentBranch(cwd);
  if (branch !== null) lines.push(`branch ${branch}`);
  if (!resume) lines.push(`plan start ${stamp(now)}`);
  const directory = join7(cwd, RUNS);
  mkdirSync4(directory, { recursive: true });
  if (!resume) clearEarlierRun(cwd);
  writeFileSync3(metricsPath(cwd), `${lines.join("\n")}
`);
  if (!args.includes("--no-tokens") && !resume) writeFileSync3(join7(directory, "tokens.md"), "");
}

// scripts/run-state/tree.ts
import { copyFileSync, existsSync as existsSync7, mkdtempSync, rmSync as rmSync4, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join8, resolve as resolve4 } from "node:path";
function copyIndex(cwd, index) {
  const source = git(cwd, ["rev-parse", "--git-path", "index"]);
  if (source.status !== 0) return;
  const file = resolve4(cwd, source.stdout.trim());
  if (!existsSync7(file)) return;
  const seconds = Number(statSync(file, { bigint: true }).mtimeMs / 1000n);
  copyFileSync(file, index);
  utimesSync(index, seconds, seconds);
}
function worktreeTree(cwd) {
  const directory = mkdtempSync(join8(tmpdir(), "run-state-index-"));
  try {
    const index = join8(directory, "index");
    copyIndex(cwd, index);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const added = git(cwd, ["add", "-A"], env);
    const pruned = added.status === 0 ? git(cwd, ["rm", "-r", "-f", "-q", "--cached", "--ignore-unmatch", "--", RUNS], env) : added;
    const written = pruned.status === 0 ? git(cwd, ["write-tree"], env) : pruned;
    if (written.status !== 0) throw new Refusal(`cannot compute the tree of the worktree: ${written.stderr.trim()}`);
    return written.stdout.trim();
  } finally {
    rmSync4(directory, { recursive: true, force: true });
  }
}

// scripts/run-state/ops.ts
var PHASES = ["plan", "implement", "verify", "review", "deliver", "ci"];
var COUNTERS = ["fixRounds", "verificationFailures"];
var CLOSE_REASONS = { q: ["answered", "resolved"], f: ["fixed"] };
var BATCH_PHASES = ["contract", "contract-fix", "red", "red-fix", "green", "close", "fix", "fix-tests"];
function closeOp([id, reason], { op, text }) {
  if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
  if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
  if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
  return closeLine(id, reason);
}
function batchOp([batch], { op, text, cwd }) {
  if (!BATCH_PHASES.includes(batch)) throw new Refusal(`unknown batch phase "${batch}" in op "${op}"`);
  const sha = headSha(cwd);
  if (sha === null) throw new Refusal(`op "${op}" needs a commit: HEAD cannot be read`);
  if ([...text.matchAll(/^batch \S+ (\S+)\s*$/gm)].some((match) => match[1] === sha))
    throw new Refusal(`commit ${sha} in op "${op}" is already recorded`);
  return `batch ${batch} ${sha}`;
}
function phaseOp([phase, edge], { op, now }) {
  if (!PHASES.includes(phase)) throw new Refusal(`unknown phase "${phase}" in op "${op}"`);
  return `${phase} ${edge} ${stamp(now)}`;
}
function roundOp([round, kind], { op, now }) {
  if (kind !== "first" && kind !== "fix") throw new Refusal(`unknown round kind "${kind}" in op "${op}"`);
  return `round ${round} ${kind} start ${stamp(now)}`;
}
function incrementOp([counter], { op, text }) {
  if (!COUNTERS.includes(counter)) throw new Refusal(`unknown counter "${counter}" in op "${op}"`);
  return `${counter} ${latestCounter(text, counter) + 1}`;
}
function endOp(value, { text, cwd }) {
  const reason = endRule(text, value) ?? (value === "approved" ? verificationRule(text, worktreeTree(cwd)) : null);
  if (reason) throw new Refusal(reason);
  return endLine(value);
}
function baseOp(value, op) {
  if (!isSingleWord(value)) throw new Refusal(`base value in op "${op}" needs a value with no whitespace`);
  return `base ${value}`;
}
function conventionsOp([value], { op, text }) {
  const paths = value.split(",");
  if (paths.includes("")) throw new Refusal(`conventions value in op "${op}" holds an empty path`);
  if (!isSingleWord(value)) throw new Refusal(`conventions value in op "${op}" needs a value with no whitespace`);
  return `conventions ${[.../* @__PURE__ */ new Set([...recordedConventions(text), ...paths])].join(",")}`;
}
function assignmentOp([key, value], context) {
  if (key === "base") return baseOp(value, context.op);
  if (COUNTERS.includes(key)) {
    if (!/^\d+$/.test(value)) throw new Refusal(`counter value "${value}" in op "${context.op}" is not an integer`);
    return `${key} ${Number(value)}`;
  }
  return key === "end" ? endOp(value, context) : void 0;
}
var RULES = [
  [/^ci-handback$/, (_, { now }) => `ci handback ${stamp(now)}`],
  [/^close:(\w+):(\w+)$/, closeOp],
  [/^launch:([\w-]+):(\d+)$/, ([name, attempt]) => launchLine(name, attempt)],
  [/^accept:([\w-]+)$/, ([name]) => acceptLine(name)],
  [/^failed:([\w-]+)$/, ([name]) => failedLine(name)],
  [/^batch:([\w-]*)$/, batchOp],
  [/^(\w+):(start|end)$/, phaseOp],
  [/^round:(\d+):(\w+):start$/, roundOp],
  [/^(\w+)\+1$/, incrementOp],
  [/^conventions\+=([\s\S]*)$/, conventionsOp],
  [/^(\w+)=([\s\S]*)$/, assignmentOp]
];
function opLine(context) {
  for (const [pattern, build] of RULES) {
    const match = context.op.match(pattern);
    const line = match === null ? void 0 : build(match.slice(1), context);
    if (line !== void 0) return line;
  }
  throw new Refusal(`unknown op "${context.op}"`);
}
function applyOps(metricsText, ops2, { now, cwd }) {
  let text = metricsText;
  const added = [];
  for (const op of ops2) {
    const line = opLine({ op, text, now, cwd });
    added.push(line);
    text = `${withNewline(text)}${line}
`;
  }
  return added;
}

// scripts/run-state/replies.ts
import { existsSync as existsSync8, readdirSync as readdirSync5, readFileSync as readFileSync4, writeFileSync as writeFileSync4 } from "node:fs";
import { join as join9 } from "node:path";
function runFile(cwd, path6, label) {
  const file = repositoryPath(cwd, path6);
  if (!file.startsWith(`${RUNS}/`) || !file.endsWith(".md") || !existsSync8(join9(cwd, file))) {
    throw new Refusal(`${label} "${path6}" is not an existing .md file under ${RUNS}/`);
  }
  return file;
}
function writeStatus(file, word) {
  const lines = readFileSync4(file, "utf8").split("\n");
  lines.splice(0, lines[0].startsWith("Status: ") ? 1 : 0, `Status: ${word}`);
  writeFileSync4(file, lines.join("\n"));
}
function reply(args, { cwd }) {
  const [path6, word, flag, record2] = args;
  const recorded = args.length === 4 && flag === "--record";
  if (args.length !== 2 && !recorded) throw new Refusal("reply needs <report path> <word> [--record <record file>]");
  if (!REPLY_WORDS.includes(word)) throw new Refusal(`reply word "${word}" is not one of ${REPLY_WORDS.join("|")}`);
  const report = runFile(cwd, path6, "report");
  const recordFile = recorded ? runFile(cwd, record2, "record") : null;
  writeStatus(join9(cwd, report), word);
  if (recordFile !== null) appendRecordLines(join9(cwd, recordFile), [replyLine(report, word)]);
  return { code: 0, stdout: "", stderr: "" };
}
function unrecordedReply(cwd, launchName, report, word) {
  const declared = declaredReply(readFileSync4(join9(cwd, RUNS, `launch_${launchName}.md`), "utf8"));
  if (declared?.report !== report) return null;
  const { record: record2 } = declared;
  if (hasReplyAfterLaunch(readText(join9(cwd, record2)), launchName, replyLine(report, word))) return null;
  return `${record2} holds no \`${replyLine(report, word)}\` after the last launch of ${launchName}: run the \`Reply:\` command of ${RUNS}/launch_${launchName}.md`;
}
function launchNames(cwd) {
  const directory = join9(cwd, RUNS);
  const files = existsSync8(directory) ? readdirSync5(directory) : [];
  return files.flatMap((name) => name.match(/^launch_(.+)\.md$/)?.[1] ?? []);
}
function checkReply(args, { cwd }) {
  const [path6, word] = args;
  if (args.length !== 2) throw new Refusal("check-reply needs <report path> <word>");
  const report = repositoryPath(cwd, path6);
  const reason = launchNames(cwd).map((name) => unrecordedReply(cwd, name, report, word)).find(Boolean);
  return reason ? { code: 2, stdout: "", stderr: `${reason}
` } : { code: 0, stdout: "", stderr: "" };
}

// scripts/run-state/verification.ts
import { spawnSync as spawnSync3 } from "node:child_process";
import { existsSync as existsSync11, readFileSync as readFileSync5, realpathSync } from "node:fs";
import { isAbsolute, join as join12 } from "node:path";

// hooks/lib/shell-words.ts
var HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
var SEPARATORS = /* @__PURE__ */ new Set([";", "\n", "|", "&"]);
var SUBSHELL_PARENS = /* @__PURE__ */ new Set(["(", ")"]);
var SUBSTITUTION_OPENERS = /* @__PURE__ */ new Set(["$", "<", ">"]);
var withoutHeredocs = (command) => command.replace(HEREDOC, (_match, _quote, _tag, restOfLine) => restOfLine);
var isRedirectAmpersand = (command, index) => command[index - 1] === ">" || command[index - 1] === "<" || command[index + 1] === ">";
var isDoubledOperator = (command, index) => (command[index] === "&" || command[index] === "|") && command[index + 1] === command[index];
var isPipeWithStderr = (command, index) => command[index] === "|" && command[index + 1] === "&";
var opensSubstitution = (command, index) => command[index] === "(" && SUBSTITUTION_OPENERS.has(command[index - 1]);
function cut(state) {
  state.out.push(state.current);
  state.current = "";
}
function takeQuoted(state, command, index) {
  const c = command[index];
  state.current += c;
  if (c === "\\" && state.quote === '"') {
    state.current += command[index + 1] ?? "";
    return index + 1;
  }
  if (c === state.quote) state.quote = null;
  return index;
}
function takeParen(state, command, index) {
  const c = command[index];
  if (state.substitutionDepth === 0 && !opensSubstitution(command, index)) {
    cut(state);
    return;
  }
  state.substitutionDepth += c === "(" ? 1 : -1;
  state.current += c;
}
function takeEscape(state, command, index) {
  const next3 = command[index + 1] ?? "";
  state.current += next3 === "\n" ? " " : command[index] + next3;
  return index + 1;
}
function takeSeparator(state, command, index) {
  cut(state);
  return isDoubledOperator(command, index) || isPipeWithStderr(command, index) ? index + 1 : index;
}
function takeUnquoted(state, command, index) {
  const c = command[index];
  if (c === "\\") return takeEscape(state, command, index);
  if (c === '"' || c === "'") {
    state.quote = c;
    state.current += c;
    return index;
  }
  if (c === "&" && isRedirectAmpersand(command, index)) {
    state.current += c;
    return index;
  }
  if (SUBSHELL_PARENS.has(c)) {
    takeParen(state, command, index);
    return index;
  }
  if (SEPARATORS.has(c)) return takeSeparator(state, command, index);
  state.current += c;
  return index;
}
function segments(command) {
  const state = { out: [], current: "", quote: null, substitutionDepth: 0 };
  for (let i = 0; i < command.length; i++) {
    i = state.quote ? takeQuoted(state, command, i) : takeUnquoted(state, command, i);
  }
  cut(state);
  return state.out.filter((segment) => segment.trim());
}
function doubleQuoted(segment, start) {
  let text = "";
  let i = start;
  while (i < segment.length && segment[i] !== '"') {
    if (segment[i] === "\\" && /["\\$`]/.test(segment[i + 1] ?? "")) {
      text += segment[i + 1];
      i += 2;
      continue;
    }
    text += segment[i++];
  }
  return { text, next: i + 1 };
}
function wordPiece(segment, i) {
  const c = segment[i];
  if (c === "'") {
    const close = segment.indexOf("'", i + 1);
    const end = close < 0 ? segment.length : close;
    return { text: segment.slice(i + 1, end), next: end + 1 };
  }
  if (c === '"') return doubleQuoted(segment, i + 1);
  if (c === "\\") return { text: segment[i + 1] ?? "", next: i + 2 };
  return { text: c, next: i + 1 };
}
function words(segment) {
  const out = [];
  let i = 0;
  while (i < segment.length) {
    while (i < segment.length && /\s/.test(segment[i])) i++;
    if (i >= segment.length) break;
    let text = "";
    while (i < segment.length && !/\s/.test(segment[i])) {
      const piece = wordPiece(segment, i);
      text += piece.text;
      i = piece.next;
    }
    out.push(text);
  }
  return out;
}

// hooks/lib/command-template.ts
var FILE_PLACEHOLDER = "<file>";
var FILES_PLACEHOLDER = "<file>\u2026";
var FILE_LIST_FORM = "<file> <file> \u2026";
var PLACEHOLDER = /(<[^>]+>)/;
var WHOLE_PLACEHOLDER = /^<[^>]+>$/;
var FILE_WORD = /^[A-Za-z0-9_@][A-Za-z0-9_@/.+()[\]-]*$/;
var CAPTURES = {
  "<pkg>": "(?<pkg>[A-Za-z0-9@][A-Za-z0-9@_/-]*(?:\\.[A-Za-z0-9@_/-]+)*)",
  "<unit project>": "(?<unit>[A-Za-z0-9_.-]+)",
  "<title>": "(?<title>[A-Za-z0-9 _.,:+/@#-]+)"
};
var QUOTED_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"/g;
var UNQUOTED_GLOB = /[*?[\]{}~&;|<>`$()]/;
var ESCAPABLE = /[.*+?^${}()|[\]\\]/g;
var COMPOSITE_SEPARATOR = " && ";
function readWord(text, start, closer) {
  let word = "";
  let i = start;
  while (i < text.length && !/\s/.test(text[i]) && text[i] !== closer) {
    if (text[i] === "<") {
      const end = text.indexOf(">", i);
      word += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (text[i] !== "'") word += text[i];
    i++;
  }
  return { word, next: i };
}
function wordPattern(word, lenient) {
  const source = word.split(PLACEHOLDER).map((part) => {
    if (lenient && WHOLE_PLACEHOLDER.test(part)) return ".+";
    return CAPTURES[part] ?? part.replace(ESCAPABLE, "\\$&");
  }).join("");
  return new RegExp(`^${source}$`);
}
function wordElement(word, lenient) {
  if (word === FILE_PLACEHOLDER || word === FILES_PLACEHOLDER) return { files: true };
  if (lenient && WHOLE_PLACEHOLDER.test(word)) return { any: true };
  return { pattern: wordPattern(word, lenient) };
}
function parseElements(text, start, closer, lenient) {
  const elements = [];
  let i = start;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    if (text[i] === closer) return { elements, next: i + 1 };
    if (text[i] === "[") {
      const inner = parseElements(text, i + 1, "]", lenient);
      elements.push({ optional: inner.elements });
      i = inner.next;
      continue;
    }
    const { word, next: next3 } = readWord(text, i, closer);
    elements.push(wordElement(word, lenient));
    i = next3;
  }
  return { elements, next: i };
}
var parseTemplate = (template2, lenient) => parseElements(template2.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, void 0, lenient).elements;
var isFileWord = (word) => FILE_WORD.test(word) && !word.split("/").includes("..");
function matchRun({ elements, argv, position, captures }) {
  const [element, ...rest] = elements;
  let end = position;
  while (end < argv.length && (element.any || isFileWord(argv[end]))) end++;
  for (let stop = end; stop > position; stop--) {
    const next3 = element.files ? { ...captures, files: argv.slice(position, stop) } : captures;
    const found = matchFrom({ elements: rest, argv, position: stop, captures: next3 });
    if (found) return found;
  }
  return void 0;
}
function matchFrom(match) {
  const { elements, argv, position, captures } = match;
  if (elements.length === 0) return position === argv.length ? captures : void 0;
  const [element, ...rest] = elements;
  if (element.optional) {
    return matchFrom({ ...match, elements: [...element.optional, ...rest] }) ?? matchFrom({ ...match, elements: rest });
  }
  if (element.files || element.any) return matchRun(match);
  const matched = position < argv.length ? element.pattern?.exec(argv[position]) : null;
  return matched ? matchFrom({ elements: rest, argv, position: position + 1, captures: { ...captures, ...matched.groups } }) : void 0;
}
var matchTemplate = (template2, argv, lenient = false) => matchFrom({ elements: parseTemplate(template2, lenient), argv, position: 0, captures: { files: [] } });
var SPECIAL_WORD = /[*?[\]{}~&;|<>`$()'"\\]/;
var PLAIN_CHARACTERS = "[A-Za-z0-9_./:@%+=,-]";
var ALLOWED_WORD = `(?:${PLAIN_CHARACTERS}|'[^']*')+(?![^\\s>])`;
var ALLOWED_REDIRECTION = `\\s*(?:2?>>?\\s*${PLAIN_CHARACTERS}+|2>&1)`;
var ALLOWED_TEXT = new RegExp(`^(${ALLOWED_WORD}(?:\\s+(?!\\d+>)${ALLOWED_WORD})*)(?:${ALLOWED_REDIRECTION})*\\s*$`);
var quoteWord = (word) => word === "" || !/\s/.test(word) && SPECIAL_WORD.test(word) ? `'${word.replaceAll("'", "'\\''")}'` : word;
var joinArgv = (argv) => argv.map(quoteWord).join(" ");
function singleSimpleCommand(command) {
  if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ""))) return void 0;
  const parts = segments(withoutHeredocs(command));
  return parts.length === 1 ? words(parts[0]) : void 0;
}
function commandMatchesTemplate(template2, command) {
  const parts = template2.split(COMPOSITE_SEPARATOR);
  const commands = segments(withoutHeredocs(command));
  if (parts.length !== commands.length) return false;
  return parts.every((part, index) => {
    const argv = singleSimpleCommand(commands[index]);
    return argv !== void 0 && matchTemplate(part, argv, true) !== void 0;
  });
}
var matchesCommandTemplate = (command, templates) => templates.some((template2) => commandMatchesTemplate(template2, command));

// hooks/lib/unit-dir.ts
import { existsSync as existsSync9 } from "node:fs";
import { join as join10, posix as posix4 } from "node:path";
var matchesAny = (path6, globs) => globs.some((glob) => posix4.matchesGlob(path6, glob));
var hasUnit = (environment2) => environment2.unit !== void 0;
function pathUnderDir(root, dir, file) {
  if (existsSync9(join10(root, dir, file))) return file;
  const prefix = `${posix4.join(dir, "/")}`;
  return file.startsWith(prefix) && existsSync9(join10(root, file)) ? file.slice(prefix.length) : void 0;
}
function isUnitTestUnderDir(root, { dir = "", files }, file) {
  const kept = pathUnderDir(root, dir, file);
  return kept !== void 0 && matchesAny(posix4.join(dir, kept), files);
}
var runFilesOf = ({ run_file }, argv) => matchTemplate(run_file, argv)?.files ?? [];
function candidatesOf(binding, argv) {
  return (binding.environments ?? []).filter(hasUnit).flatMap((environment2) => {
    const files = runFilesOf(environment2.unit, argv);
    return files.length === 0 ? [] : [{ environment: environment2, files }];
  });
}
var isCheckOf = (command, { checks = [] }) => matchesCommandTemplate(command, checks);
function soleCheckOwner(command, environments) {
  const argv = singleSimpleCommand(command);
  if (argv === void 0) return void 0;
  const owners = environments.filter((environment2) => runFilesOf(environment2.unit, argv).length > 0 && isCheckOf(command, environment2));
  return owners.length === 1 ? owners[0] : void 0;
}
function chosenAmong(root, command, candidates) {
  const owners = candidates.filter(({ environment: environment2 }) => isCheckOf(command, environment2));
  if (owners.length === 1) return owners;
  const declaring = owners.length === 0 ? candidates : owners;
  const holding = declaring.filter(
    ({ environment: environment2, files }) => environment2.unit.dir !== void 0 && files.some((file) => isUnitTestUnderDir(root, environment2.unit, file))
  );
  if (holding.length > 0) return holding;
  return declaring.some(({ environment: environment2 }) => environment2.unit.dir === void 0) ? [] : declaring;
}
function unitRunWithDir(root, binding, command) {
  const argv = singleSimpleCommand(command);
  if (argv === void 0) return void 0;
  const chosen = chosenAmong(root, command, candidatesOf(binding, argv));
  const environments = chosen.map(({ environment: environment2 }) => environment2);
  if (environments.length === 0 || environments.some(({ unit }) => unit.dir === void 0)) return void 0;
  const holds = ({ environment: environment2, files }) => files.some((file) => isUnitTestUnderDir(root, environment2.unit, file));
  return { argv, files: chosen[0].files, environments, ambiguous: chosen.filter(holds).length > 1 };
}
var dirsOf = ({ environments }) => environments.map(({ unit }) => unit.dir).join(", ");

// hooks/lib/scoped-runs.ts
var BINDING_RELATIVE_PATH = ".agent-factory/binding.json";
var bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;
function unitRunFiles(binding) {
  const runs = (binding?.environments ?? []).filter(hasUnit).map((environment2) => environment2.unit.run_file);
  return [...new Set(runs)].filter((run) => typeof run === "string");
}

// hooks/lib/verify-wrapper.ts
var matchesTemplate = matchesCommandTemplate;
function declaredTemplates(binding, kind) {
  const kinds = binding?.tests?.kinds ?? [];
  const runs = kinds.map((item) => item.run).filter((run) => typeof run === "string");
  const checks = [
    ...(binding?.environments ?? []).flatMap((environment2) => environment2.checks ?? []),
    ...binding?.harness_checks ?? [],
    ...kinds.flatMap((item) => item.checks ?? [])
  ];
  if (kind === "final") return runs;
  if (kind === "gate") return [...checks, ...unitRunFiles(binding)];
  return [...checks, ...runs];
}
var WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);

// scripts/run-state/unit-paths.ts
import { existsSync as existsSync10 } from "node:fs";
import { join as join11 } from "node:path";
var NOT_RUN = "not run \u2014 no unit test file";
function hasUnitTestOnDisk(root, { files }) {
  const listed = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).stdout.split("\0");
  return listed.some((file) => file !== "" && matchesAny(file, files) && existsSync10(join11(root, file)));
}
function wholeRun(root, binding, command) {
  const environments = (binding.environments ?? []).filter(hasUnit);
  const isRun = ({ unit }) => unit.run !== void 0 && matchesCommandTemplate(command, [unit.run]);
  const suites = environments.filter(isRun);
  if (suites.length === 0) return void 0;
  const elsewhere = (binding.environments ?? []).some(
    (environment2) => environment2.checks?.includes(command) && !(hasUnit(environment2) && isRun(environment2))
  );
  const skipped = !elsewhere && !suites.some(({ unit }) => hasUnitTestOnDisk(root, unit));
  return { command: skipped ? void 0 : command, notes: [] };
}
function keptPath(root, run, file) {
  for (const { unit } of run.environments) {
    const path6 = pathUnderDir(root, unit.dir, file);
    if (path6 !== void 0) return { unit, path: path6 };
  }
  if (existsSync10(join11(root, file))) return void 0;
  throw new Refusal(
    `${file} does not exist, neither under ${dirsOf(run)} nor at the root of the repository: correct the path and run the command once more`
  );
}
function fileRun(root, run) {
  const resolved = run.files.map((file) => ({ file, kept: keptPath(root, run, file) }));
  const dropped = resolved.filter(({ kept: kept2 }) => kept2 === void 0).map(({ file }) => file);
  const notes = dropped.length === 0 ? [] : [`dropped, outside ${dirsOf(run)}: ${dropped.join(", ")}`];
  const kept = resolved.flatMap((item) => item.kept === void 0 ? [] : [item.kept]);
  const isTest = ({ unit, path: path6 }) => matchesAny(join11(unit.dir, path6), unit.files);
  if (!kept.some(isTest)) return { command: void 0, notes };
  const start = run.argv.findLastIndex((_, index) => run.files.every((file, offset) => run.argv[index + offset] === file));
  const argv = [...run.argv.slice(0, start), ...kept.map(({ path: path6 }) => path6), ...run.argv.slice(start + run.files.length)];
  return { command: joinArgv(argv), notes };
}
function unitCommand(root, binding, command) {
  const whole = wholeRun(root, binding, command);
  if (whole !== void 0) return whole;
  const run = unitRunWithDir(root, binding, command);
  if (run === void 0) return { command, notes: [] };
  if (run.ambiguous) {
    throw new Refusal(`"${command}" is ambiguous: unit test files under ${dirsOf(run)}; pass the files of one environment`);
  }
  return fileRun(root, run);
}

// scripts/run-state/verification.ts
function readBinding(cwd) {
  try {
    return JSON.parse(readFileSync5(join12(cwd, ".agent-factory", "binding.json"), "utf8"));
  } catch {
    return {};
  }
}
function verify(args, { cwd }) {
  const [kind] = args;
  const separator = args.indexOf("--");
  if (kind !== "gate" && kind !== "final" || separator !== 1 || separator === args.length - 1) {
    throw new Refusal("verify needs <gate|final> -- <command>");
  }
  const given = joinArgv(args.slice(separator + 1));
  const binding = readBinding(cwd);
  if (!matchesTemplate(given, declaredTemplates(binding, kind))) {
    throw new Refusal(`"${given}" matches no ${kind === "final" ? "test kind run" : "environment or test kind check"} the project declares`);
  }
  const { command, notes } = kind === "gate" ? unitCommand(cwd, binding, given) : { command: given, notes: [] };
  const printed = (lines) => lines.map((line) => `${line}
`).join("");
  if (command === void 0) return { code: 0, stdout: printed([...notes, NOT_RUN]), stderr: "" };
  const ran = spawnSync3("bash", ["-c", command], { cwd, stdio: "inherit" });
  const code = ran.status ?? 1;
  if (existsSync11(metricsPath(cwd))) appendRecordLines(metricsPath(cwd), [verifyLine(kind, code === 0, worktreeTree(cwd), command)]);
  return { code, stdout: printed(notes), stderr: "" };
}
function acceptedCommand(cwd, command) {
  try {
    return unitCommand(cwd, readBinding(cwd), command).command ?? command;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return command;
  }
}
function changedSinceHarnessVersion(cwd, version) {
  const diff = git(cwd, ["diff", "--name-only", version]);
  if (diff.status !== 0) throw new Refusal(`cannot read the changes since harnessVersion ${version}: ${diff.stderr.trim()}`);
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard"]);
  const added = untracked.stdout.split("\n").filter((name) => !name.startsWith(`${RUNS}/`));
  return [...diff.stdout.split("\n"), ...added].filter(Boolean);
}
function acceptedTarget(cwd, file) {
  const target = repositoryPath(realpathSync(cwd), file);
  if (target === "" || target === ".." || target.startsWith("../") || isAbsolute(target)) {
    throw new Refusal(`${file} is outside the repository: only a file of the repository can be accepted`);
  }
  return target;
}
function verifyAccept(args, { cwd }) {
  const [command, file] = args;
  if (args.length !== 2 || command === "" || file === "") throw new Refusal('verify-accept needs "<command>" <file>');
  if (!existsSync11(metricsPath(cwd))) throw new Refusal(`${METRICS} is missing: run init first`);
  const version = recordedHarnessVersion(readMetrics(cwd));
  if (version === void 0) throw new Refusal("the metrics file has no harnessVersion line: cannot tell whether the file belongs to the block");
  const target = acceptedTarget(cwd, file);
  if (changedSinceHarnessVersion(cwd, version).includes(target)) {
    throw new Refusal(`${file} changed since harnessVersion ${version}, so it belongs to the block: fix the failure instead of accepting it`);
  }
  const recorded = unitCommand(cwd, readBinding(cwd), command).command ?? command;
  appendRecordLines(metricsPath(cwd), [verifyAcceptLine(worktreeTree(cwd), recorded, file)]);
  return { code: 0, stdout: "", stderr: "" };
}

// scripts/run-state/main.ts
var outcome = (code, stderr = "") => ({ code, stdout: "", stderr: stderr && `${stderr}
` });
function initCommand(args, context) {
  init(args, context);
  return { ...outcome(0), stdout: `wrote ${METRICS}
` };
}
function checkRunCommand(_args, { cwd }) {
  if (!existsSync12(metricsPath(cwd))) return outcome(2, `${METRICS} is missing`);
  const reason = checkRun(readMetrics(cwd), currentBranch(cwd));
  return reason ? outcome(2, reason) : outcome(0);
}
function checkEndCommand(_args, { cwd }) {
  const reason = checkEnd(readMetrics(cwd));
  return reason ? outcome(2, reason) : outcome(0);
}
function recordOps(ops2, { cwd, now }) {
  const added = applyOps(readMetrics(cwd), ops2, { now, cwd });
  mkdirSync5(join13(cwd, RUNS), { recursive: true });
  appendRecordLines(metricsPath(cwd), added);
  return outcome(0);
}
var COMMANDS = {
  init: initCommand,
  "check-run": checkRunCommand,
  "check-end": checkEndCommand,
  "check-reply": checkReply,
  "verify-accept": verifyAccept,
  entry,
  reply,
  restore,
  verify
};
function main(argv, context) {
  try {
    if (argv.length === 0) throw new Refusal("no op given");
    const [command, ...args] = argv;
    return Object.hasOwn(COMMANDS, command) ? COMMANDS[command](args, context) : recordOps(argv, context);
  } catch (error) {
    if (error instanceof Refusal) return outcome(1, error.message);
    throw error;
  }
}

// scripts/orchestrate/run-record.ts
function ops(run, ...names) {
  const result = main(names, { cwd: run.cwd, now: run.now });
  if (result.code !== 0) throw new Refusal(`run-state ${names.join(" ")}: ${result.stderr.trim()}`);
}
function once(run, pattern, ...names) {
  if (!pattern.test(metrics(run))) ops(run, ...names);
}
var accepted = (run, name) => isAccepted(metrics(run), name);
function accept(run, name) {
  if (!accepted(run, name)) ops(run, `accept:${name}`);
}
function register(run, kind, text) {
  const files = runFiles(run, new RegExp(`^entry_${ENTRY_PREFIXES[kind]}\\d+\\.md$`));
  if (files.some((file) => read(run, file).trim() === text)) return;
  const result = main(["entry", kind], { cwd: run.cwd, now: run.now, input: text });
  if (result.code !== 0) throw new Refusal(`run-state entry ${kind}: ${result.stderr.trim()}`);
}

// scripts/orchestrate/text.ts
var REJECTED = "The previous report was rejected: ";
var list = (title, items) => items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `- ${item}`)];
function pointers(envs) {
  const skills = unique(envs.flatMap((env) => env.skills ?? []));
  const sections = unique(envs.flatMap((env) => env.docSections ?? []));
  return [
    "## Skills",
    ...skills.length === 0 ? ["None"] : skills.map((skill) => `- \`${skill}\``),
    "Read the sections each line names (a line naming none: the whole SKILL.md); do not load the others.",
    `Doc sections: ${sections.join("; ") || "those bearing on the files of the diff"}`
  ];
}
var owedList = (owed) => list("Owed items of your last report (the only work left)", owed);

// scripts/orchestrate/launches.ts
var record = (run) => run.recordFile === void 0 ? metrics(run) : read(run, run.recordFile);
var resumed = (run) => !/^plan start /m.test(metrics(run));
var attempts = (run, name) => attemptsOf(record(run), name);
var replyOf = (run, name, report) => replyWordOf(record(run), name, report);
function recordLaunch(run, name, attempt) {
  if (run.recordFile === void 0) return ops(run, `launch:${name}:${attempt}`);
  mkdirSync6(dirname2(join14(run.cwd, run.recordFile)), { recursive: true });
  append(run, run.recordFile, `${launchLine(name, attempt)}
`);
}
function adoptResumedReport(run, name, report) {
  if (run.recordFile !== void 0 || !resumed(run) || attempts(run, name) > 0) return;
  const word = read(run, report).split("\n")[0].match(/^Status: (\S+)\s*$/)?.[1];
  if (word === void 0 || !REPLY_WORDS.includes(word)) return;
  recordLaunch(run, name, 1);
  ops(run, "reply", report, word, "--record", METRICS);
}
function status(run, name, report) {
  adoptResumedReport(run, name, report);
  if (!has(run, report)) return "absent";
  const word = replyOf(run, name, report);
  return word === "done" || word === "blocked" ? word : "absent";
}
var modifiedAt = (run, path6) => statSync2(join14(run.cwd, path6), { throwIfNoEntry: false })?.mtimeMs ?? 0;
var spent = (run, { name, report }) => replyOf(run, name, report) !== void 0 || modifiedAt(run, report) > modifiedAt(run, launchFile(name));
var failedAgain = (launch) => new Stop(`sub-agent failed again: ${launch.name} left no report after one relaunch`, "early", { failed: launch.name });
function recordFailure(run, stop) {
  if (stop.failed && run.recordFile === void 0) once(run, new RegExp(`^${failedLine(stop.failed)}$`, "m"), `failed:${stop.failed}`);
}
function withKeptRejection(run, name, text) {
  const written = text.split("\n");
  const kept = read(run, launchFile(name)).split("\n").find((line) => line.startsWith(REJECTED) && !written.includes(line));
  return kept === void 0 ? text : `${text}
${kept}`;
}
function prepare(run, launch) {
  const last = attempts(run, launch.name);
  const repeated = last > 0 && !spent(run, launch);
  const text = launch.text().replace(/\n+$/, "");
  if (last === 0) {
    remove(run, launch.report);
    for (const path6 of launch.stale ?? []) remove(run, path6);
  }
  const reply2 = replyCommandLine(launch.report, run.recordFile ?? METRICS);
  write(run, launchFile(launch.name), `${repeated ? withKeptRejection(run, launch.name, text) : text}
${reply2}
`);
  if (!repeated) recordLaunch(run, launch.name, last + 1);
  return { role: launch.role, file: launchFile(launch.name), name: launch.name };
}
function isMissing(run, launch) {
  const state = status(run, launch.name, launch.report);
  if (state === "blocked" && attempts(run, launch.name) < 2) remove(run, launch.report);
  if (state === "blocked" && attempts(run, launch.name) >= 2) throw failedAgain(launch);
  return status(run, launch.name, launch.report) === "absent";
}
function launchMissing(run, step, launches) {
  const missing = launches.filter((launch) => isMissing(run, launch));
  if (missing.length === 0) return;
  const exhausted = missing.find((launch) => attempts(run, launch.name) >= 2 && spent(run, launch));
  if (exhausted) throw failedAgain(exhausted);
  halt(run, { ...step, launches: missing.map((launch) => prepare(run, launch)) });
}

// scripts/orchestrate/repository.ts
var projectBase = (run) => run.binding.ci.base_branch ?? "main";
var baseBranch = (run) => recordedBase(metrics(run)) ?? projectBase(run);
var branchRef = (run, branch) => gitOut(run, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`) ? `origin/${branch}` : branch;
function baseRef(run) {
  const recorded = recordedBase(metrics(run));
  return recorded === void 0 ? `origin/${projectBase(run)}` : branchRef(run, recorded);
}
var range = (run, base) => run.head ? `${base} ${run.head}` : base;
var currentBranchName = (run) => currentBranch(run.cwd) ?? "";
function changedSince(run, base) {
  if (run.head) return outsideRuns(gitOut(run, "diff", "--name-only", base, run.head).split("\n"));
  const tracked = gitOut(run, "diff", "--name-only", base).split("\n");
  const untracked = gitOut(run, "ls-files", "--others", "--exclude-standard").split("\n");
  return outsideRuns([...tracked, ...untracked]);
}
function blockStart(run) {
  return gitOut(run, "merge-base", baseRef(run), "HEAD") || recordedHarnessVersion(metrics(run)) || gitOut(run, "rev-list", "--max-parents=0", "HEAD");
}

// scripts/retry.ts
var sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// scripts/orchestrate/commits.ts
var COMMIT_MUTEX = `${RUNS}/commit.lock`;
var MUTEX_TIMEOUT_MS = 3e4;
var MUTEX_RETRY_MS = 200;
var TRAILER = "Agent-Environment";
function acquire(mutex) {
  const deadline = Date.now() + MUTEX_TIMEOUT_MS;
  for (; ; ) {
    try {
      mkdirSync7(mutex);
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (Date.now() > deadline) throw new Refusal(`${COMMIT_MUTEX} is still held after 30 s: remove it when no commit is running`);
      sleep(MUTEX_RETRY_MS);
    }
  }
}
function withMutex(run, action) {
  const mutex = join15(run.cwd, COMMIT_MUTEX);
  mkdirSync7(dirname3(mutex), { recursive: true });
  acquire(mutex);
  try {
    return action();
  } finally {
    rmSync5(mutex, { recursive: true, force: true });
  }
}
function commitPaths(run, paths, message, env) {
  const known = paths.filter((path6) => has(run, path6) || gitOut(run, "ls-files", "--", path6) !== "");
  if (known.length === 0) return { sha: null };
  const added = git(run.cwd, ["add", "--", ...known]);
  if (added.status !== 0) return { error: added.stderr.trim() };
  if (git(run.cwd, ["diff", "--cached", "--quiet"]).status === 0) return { sha: null };
  const committed = git(run.cwd, ["commit", "-m", message, "-m", `${TRAILER}: ${env}`]);
  if (committed.status !== 0) {
    git(run.cwd, ["reset", "--quiet", "--", ...known]);
    return { error: `${committed.stdout}${committed.stderr}`.trim() };
  }
  return { sha: headSha(run.cwd) };
}
var subject = (entry2, batch) => `${entry2.type}(${entry2.scope}): ${entry2.summary} \u2014 ${batch} (${entry2.id})`;
function dirtyFiles(run, envs, held) {
  const status2 = git(run.cwd, ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]).stdout;
  return outsideRuns(status2.split("\0").map((line) => line.slice(3))).filter((file) => owns(run, envs, file) || !owns(run, held, file));
}
function launchCommits(run, env, messages) {
  const log = gitOut(
    run,
    ...["-c", "core.quotePath=false", "log", "--no-renames", "--diff-merges=first-parent", "--name-only"],
    `--format=%x01%s%x02%(trailers:key=${TRAILER},valueonly,separator=%x2C)`,
    `${blockStart(run)}..HEAD`
  );
  const wanted = messages.map((message) => `${message}${env}`);
  return log.split("").map((commit) => commit.split("\n")).filter(([identity]) => wanted.includes(identity)).map(([, ...files]) => files);
}
function registerCrossing(run, { env, envs, entry: entry2, batch }, files) {
  const { allowed } = runRecord(run.cwd);
  const permitted = (file) => allowed.some((path6) => isUnder(path6, file));
  const foreign = files.filter((file) => environmentOfFile(run, file) !== void 0 && !owns(run, envs, file) && !permitted(file));
  if (foreign.length > 0) register(run, "decision", `${subject(entry2, batch)} [${env}] holds files of another environment: ${foreign.join(", ")}`);
}
function commitPoint(run, point) {
  const { env, envs, held, entry: entry2, batch, phase, name } = point;
  if (resumed(run) && launchCommits(run, env, [subject(entry2, batch)]).length > 0) return;
  const files = dirtyFiles(run, envs, held);
  const result = withMutex(run, () => {
    const committed = commitPaths(run, files, subject(entry2, batch), env);
    if (committed.sha) ops(run, `batch:${phase}`);
    return committed;
  });
  if (result.error)
    halt(run, {
      id: "commit-rejected",
      title: `the commit of ${name} was rejected: continue its developer with the hook output, then run next`,
      fragments: ["decide-developer"],
      notes: [result.error]
    });
  if (result.sha === null) return;
  registerCrossing(run, point, files);
  if (!run.noPr) run.pushes.push(`git push -u origin ${currentBranchName(run)}`);
}

// scripts/orchestrate/reports.ts
var sectionOf = (text, heading) => text.split(new RegExp(`^### ${heading}\\s*$`, "m"))[1]?.split(/^##/m)[0] ?? "";
var unbulleted = (line) => line.replace(/^\s*-\s*/, "").trim();
var issuesIn = (text) => sectionOf(text, "Issues").split("\n").map(unbulleted).filter((line) => line !== "" && !/^None\b/.test(line));
var owedItems = (text) => issuesIn(text).filter((line) => /Needs UI evidence: |Criterion C\d+ uncovered/.test(line));
var markedLines = (text, marker) => text.split("\n").filter((line) => line.includes(marker) && !/:\s*None\b/.test(line)).map(unbulleted);
function commandRows(text, outcome2) {
  const rows = new RegExp(`^\\| *\`?(.+?)\`? *\\| *${outcome2}\\b`, "gm");
  return [...sectionOf(text, "Commands").matchAll(rows)].map((match) => match[1]);
}
var failedRows = (text) => commandRows(text, "FAIL");
function soloFiles(text) {
  return [...text.matchAll(/^- `([^`]+)`[^\n]*?: *(pasa solo|falla también solo)/gm)].map((match) => ({
    file: match[1],
    alone: match[2] === "pasa solo"
  }));
}
function namesFile(file, files) {
  const parts = file.split("/");
  const suffixes = parts.map((_, index) => parts.slice(-(index + 1)).join("/"));
  const own = suffixes.find((suffix) => files.every((other) => other === file || !`/${other}`.endsWith(`/${suffix}`))) ?? file;
  const pattern = new RegExp(`(?<![\\w.-])${own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
  return (line) => pattern.test(line);
}
function failedFiles(text, files) {
  const failed = failedRows(text);
  const passed = commandRows(text, "PASS");
  const output = failed.flatMap((command) => text.split(`#### \`${command}\``)[1]?.split(/^##/m)[0].split("\n") ?? []);
  const failures = output.filter((line) => /FAIL|failed|Error|✘|✗|×/.test(line));
  const passes = output.filter((line) => !failures.includes(line) && /✓|✔|\bPASS\b|\bpassed\b|^\s*ok\b/.test(line));
  const remaining = files.filter((file) => {
    const names = namesFile(file, files);
    if (passed.some(names) && !failed.some(names)) return false;
    return failures.some(names) || !passes.some(names);
  });
  return remaining.length > 0 ? remaining : files;
}

// scripts/orchestrate/developers.ts
function upholdDisputes(run, answer, env) {
  const lock = lockFile(env);
  const upheld = [...answer.matchAll(/^Upheld: (\S+)/gm)].map((match) => match[1]);
  if (upheld.length === 0 || !has(run, lock)) return;
  const kept = read(run, lock).split("\n").filter((line) => line.trim() !== "" && !upheld.includes(line.trim()));
  write(run, lock, kept.map((line) => `${line}
`).join(""));
}
function pendingIntent(run, slot, { state, names }) {
  if (state !== "absent") return void 0;
  const answered = names.map((item) => read(run, answerFile(item))).join("\n");
  return slot.intents.find((path6) => has(run, path6) && !answered.includes(path6));
}
function requireDecision(run, slot, turn) {
  const { name, report, state, answer } = turn;
  const intent = pendingIntent(run, slot, turn);
  const deviates = state === "done" && answer === "" && markedLines(read(run, report), "Design deviation:").length > 0;
  if (state !== "blocked" && !intent && !deviates) return;
  halt(run, {
    id: "decide-developer",
    title: `${name} needs a decision: read ${intent ?? report} and answer in ${answerFile(name)}`,
    fragments: ["decide-developer"]
  });
}
function developerLaunch(run, slot, { name, report, first, names, reports, owed }) {
  const answers = () => names.map((item) => read(run, answerFile(item)).trim()).filter(Boolean);
  return {
    role: "developer",
    name,
    report,
    stale: [answerFile(name), ...first ? slot.intents : []],
    text: () => slot.text({ report, previous: reports, answers: answers(), owed })
  };
}
function developer(run, slot) {
  const names = [];
  const reports = [];
  let owed = [];
  for (let turn = 1; ; turn += 1) {
    const suffix = turn === 1 ? "" : `-r${turn}`;
    const name = `${slot.name}${suffix}`;
    const report = `${RUNS}/dev_none_${slot.stem}${suffix}.md`;
    names.push(name);
    reports.push(report);
    const state = status(run, name, report);
    const answer = read(run, answerFile(name));
    if (accepted(run, name)) return { slot, name, reports, fresh: false };
    if (state === "blocked" && answer !== "") {
      upholdDisputes(run, answer, slot.env);
      continue;
    }
    requireDecision(run, slot, { name, report, state, answer, names });
    if (state !== "done")
      return { slot, name, reports, launch: developerLaunch(run, slot, { name, report, first: turn === 1, names, reports, owed }) };
    const items = owedItems(read(run, report));
    if (items.length === 0 || owed.length > 0) return { slot, name, reports, fresh: true };
    owed = items;
  }
}
function turnsOf(run, slots) {
  const turns = [];
  for (const slot of slots) {
    const clashes = (other) => pathsOverlap(environment(run, slot.env), environment(run, other.env));
    const turn = turns.findLastIndex((others) => others.some(clashes)) + 1;
    turns[turn] = [...turns[turn] ?? [], slot];
  }
  return turns;
}
function sharedWorktreeLine(run, others) {
  const named = others.map((other) => `${other.env} (${environment(run, other.env).paths.join(", ")})`).join("; ");
  return `Developers of ${named} work at the same time in this worktree: a file belongs to the environment whose path is the narrowest that contains it; never create or edit a file that belongs to one of those environments; when you need a file of theirs that does not exist yet, finish what does not depend on it and report \`blocked\` naming the file.`;
}
function toldOfOthers(run, slot, turn) {
  const others = turn.filter((other) => other.env !== slot.env);
  if (others.length === 0) return slot;
  return { ...slot, text: (input) => `${slot.text(input)}
${sharedWorktreeLine(run, others)}` };
}
function launchTogether(run, step, slots) {
  const results = slots.map((slot) => developer(run, toldOfOthers(run, slot, slots)));
  const waiting = results.flatMap((result) => result.launch ?? []);
  if (waiting.length > 0) launchMissing(run, step, waiting);
  return results;
}
function developers(run, step, slots, acceptResult) {
  return turnsOf(run, slots).flatMap(
    (turn) => launchTogether(run, step, turn).flatMap(
      (result, _, together) => acceptResult({ ...result, others: together.filter((other) => other !== result) })
    )
  );
}
function commitResult(run, result, { entry: entry2, batch, phase }) {
  const { env, plan, owned = [env] } = result.slot;
  const held = result.others.filter((other) => !accepted(run, other.name)).flatMap((other) => other.slot.owned ?? [other.slot.env]);
  commitPoint(run, { env, envs: owned, held, entry: entry2, batch, phase, name: result.name });
  if (plan) remove(run, lockFile(env));
  accept(run, result.name);
}
function acceptDeveloper(run, result, acceptance) {
  const { entry: entry2, batch } = acceptance;
  const { env, plan } = result.slot;
  run.reports.push(...result.reports.filter((path6) => has(run, path6)));
  if (result.fresh) commitResult(run, result, acceptance);
  const batches = plan ? ["red", batch] : [batch];
  const commits = launchCommits(
    run,
    env,
    batches.map((item) => subject(entry2, item))
  );
  if (run.afterApproval)
    run.afterPanel.push(...commits.map((paths) => `- \`${subject(entry2, batch)}\` \u2014 ${outsideRuns(paths).join(", ")} (review line)`));
  const files = outsideRuns(commits.flat());
  run.files.push(...files);
  return files;
}

// scripts/orchestrate/plan.ts
import { posix as posix6 } from "node:path";

// scripts/orchestrate/listed-tests.ts
import { posix as posix5 } from "node:path";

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
  const runFile2 = binding.environments.map(unitTestOf).find((unit) => unit !== void 0)?.run_file ?? "";
  const tests = [{ id: UNIT_TEST_ID, files: HARNESS_UNIT_FILES, run: harness, run_file: runFile2 }];
  return [...binding.environments, { ...harnessEnvironment, tests, checks }];
}

// scripts/orchestrate/listed-tests.ts
var BLAST_TESTS = `${RUNS}/blast_tests.md`;
var inReview = (run) => /^round 1 first start /m.test(metrics(run));
var testedEnvironments = (run) => environmentsWithHarness(run.binding);
function unitOf(run, id) {
  const environment2 = testedEnvironments(run).find((entry2) => entry2.id === id);
  return environment2 && unitTestOf(environment2);
}
var testedUnits = (run) => testedEnvironments(run).flatMap((environment2) => {
  const unit = unitTestOf(environment2);
  return unit ? [{ id: environment2.id, checks: environment2.checks, unit }] : [];
});
var isKindFile = (run, file) => testedEnvironments(run).some((environment2) => underKindGlobs(environment2, file));
function envOfTest(run, file) {
  if (isKindFile(run, file)) return void 0;
  const matching = testedEnvironments(run).filter((environment2) => unitTestOf(environment2)?.files.some((glob) => posix5.matchesGlob(file, glob))).map((environment2) => environment2.id);
  const own = environmentOfFile(run, file);
  return own !== void 0 && matching.includes(own) ? own : matching[0];
}
var itemsOf = (text) => text.split("\n").map(
  (line) => line.replace(/^\s*-\s+/, "").replaceAll("`", "").trim()
).filter(Boolean);
function refuse(cause) {
  throw new Refusal(`${answerFile("blast")}: ${cause}; fix its ## Tests section`);
}
function checkListed(run, file) {
  if (!has(run, file)) refuse(`${file} does not exist`);
  if (envOfTest(run, file) === void 0) refuse(`${file} is a file of a test kind or matches no unit test glob of any environment`);
}
function answeredTests(run) {
  const answer = answerFile("blast");
  if (!has(run, answer)) return [];
  const section2 = read(run, answer).split(/^## Tests[ \t]*$/m)[1]?.split(/^## /m)[0];
  const items = itemsOf(section2 ?? "");
  if (items.length === 0) return inReview(run) ? [] : refuse('it has no ## Tests section naming the affected test files or "None \u2014 <reason>"');
  if (/^None\b/.test(items[0])) return /^None\s*[—–:-]+\s*\S/.test(items[0]) ? [] : refuse('None needs a reason: "None \u2014 <reason>"');
  const files = items.map((file) => posix5.normalize(file));
  for (const file of files) checkListed(run, file);
  return files;
}
var engineTests = (run) => itemsOf(read(run, BLAST_TESTS)).filter((file) => has(run, file) && envOfTest(run, file) !== void 0);
var listedTests = (run) => unique([...answeredTests(run), ...engineTests(run)]);

// scripts/orchestrate/plan.ts
var RISKS = ["normal", "high"];
var PLAN_BLOCK = /^```json plan\n([\s\S]*?)\n```/m;
function boardCount(run, change) {
  return read(run, designIndex(change)).split("\n").filter((line) => /\.png\b/.test(line)).length;
}
function refuse2(cause) {
  throw new Refusal(`${PLAN}: ${cause}; fix the json plan block of that file`);
}
function parsedPlan(text) {
  const block2 = text.replace(/\r/g, "").match(PLAN_BLOCK)?.[1];
  if (block2 === void 0) refuse2("no ```json plan block");
  try {
    return JSON.parse(block2);
  } catch (error) {
    return refuse2(`the plan block is not valid JSON (${error.message})`);
  }
}
function checkEnvPlan(entry2, env, known) {
  if (!known.includes(env.env)) refuse2(`unknown environment "${env.env}" in entry ${entry2.id}`);
  for (const batch of env.green ?? []) {
    if (!Array.isArray(batch.tasks) || batch.tasks.length === 0) refuse2(`a green batch of entry ${entry2.id} has no task`);
    if (!RISKS.includes(batch.risk)) refuse2(`risk "${batch.risk}" of entry ${entry2.id} is not one of ${RISKS.join("|")}`);
  }
}
var isRepositoryFile = (run, file) => typeof file === "string" && !posix6.isAbsolute(file) && !file.startsWith("../") && posix6.normalize(file) === file && has(run, file);
function checkProtectedTests(run, entry2, { protectedTests = [] }) {
  const where = `protectedTests of entry ${entry2.id}`;
  if (!Array.isArray(protectedTests)) refuse2(`${where} is not a list of files`);
  for (const file of protectedTests) {
    if (!isRepositoryFile(run, file)) refuse2(`${where}: ${file} is not an existing repo-relative file`);
    if (envOfTest(run, file) === void 0) refuse2(`${where}: ${file} is a file of a test kind or matches no unit test glob of any environment`);
  }
}
function checkEntry(entry2, known) {
  for (const key of ["id", "type", "scope", "summary"]) if (!entry2[key]) refuse2(`an entry has no ${key}`);
  if (!Array.isArray(entry2.envs) || entry2.envs.length === 0) refuse2(`entry ${entry2.id} has no env`);
  for (const env of entry2.envs) checkEnvPlan(entry2, env, known);
}
function checkDesignSections(run, envs) {
  const packed = boardCount(run, run.change) > 0;
  const unbacked = environmentsOf(run.binding).filter((entry2) => entry2.ui !== void 0 && designReference(run, entry2.id)).find((entry2) => !(packed && envs.some((env) => env.env === entry2.id && env.ui === true)));
  if (unbacked)
    throw new Refusal(
      `${digestOf("none", unbacked.id)}: it has a ## Design reference section, but no entry of that environment has "ui": true with a .png in ${designIndex(run.change)}: follow steps/design.md, or remove the section when the issue has no design`
    );
}
function checkDesign(run, plan) {
  const envs = plan.entries.flatMap((entry2) => entry2.envs);
  const unsaid = envs.find((env) => environment(run, env.env)?.ui !== void 0 && typeof env.ui !== "boolean");
  if (unsaid) refuse2(`ui of environment "${unsaid.env}" is not true or false`);
  checkDesignSections(run, envs);
  if (envs.some((env) => env.ui === true) && boardCount(run, run.change) === 0)
    throw new Refusal(
      `${PLAN}: it says there is a design, but ${designIndex(run.change)} names no .png: build the design pack as steps/design.md says`
    );
}
function readPlan(run) {
  const plan = parsedPlan(read(run, PLAN));
  const known = environmentsOf(run.binding).map((entry2) => entry2.id);
  if (!Array.isArray(plan?.entries) || plan.entries.length === 0) refuse2("the plan has no entry");
  for (const id of plan.environments ?? []) if (!known.includes(id)) refuse2(`unknown environment "${id}"`);
  for (const entry2 of plan.entries) checkEntry(entry2, known);
  for (const entry2 of plan.entries) for (const env of entry2.envs) checkProtectedTests(run, entry2, env);
  checkDesign(run, plan);
  return plan;
}
var planEnvs = (run, id) => (run.plan?.entries ?? []).flatMap((entry2) => entry2.envs.filter((env) => env.env === id));
var requiredPlan = (run) => run.plan;
var lastEntry = (run) => requiredPlan(run).entries.at(-1);

// scripts/orchestrate/test-failure.ts
function testFailureSlot(run, { name, stem, env, runNumber, reports }) {
  return {
    name,
    stem,
    env,
    intents: [],
    text: ({ report, answers, owed }) => [
      template(run, "fix-tests", { report, digest: digestOf(run.change, env) }).trimEnd(),
      ...owedList(owed),
      `Environment: ${env}`,
      "--- TEST FAILURE ---",
      `Verification run ${runNumber}`,
      ...reports.flatMap((path6) => [`Verify report: ${path6}`, ...failedRows(read(run, path6)).map((command) => `FAIL ${command}`)]),
      "--- END TEST FAILURE ---",
      ...list("Decisions of the orchestrator", answers),
      ...pointers(planEnvs(run, env))
    ].join("\n")
  };
}

// scripts/orchestrate/coverage.ts
import { posix as posix7 } from "node:path";
function gateCommandsRun(run) {
  const lines = new RegExp(`^verify gate (?:PASS|FAIL) ${worktreeTree(run.cwd)} (.+)$`, "gm");
  return [...metrics(run).matchAll(lines)].map((match) => match[1]);
}
function isCovered(run, file, commands, harnessTestReplaces) {
  const env = envOfTest(run, file);
  const unit = unitOf(run, env);
  if (unit === void 0) return false;
  if (unit.run !== void 0 && commands.includes(unit.run)) return true;
  if (env === HARNESS_ENVIRONMENT_ID && harnessTestReplaces && commands.includes(run.binding.tests.verification.harness_test)) return true;
  return commands.some((command) => {
    const owner = soleCheckOwner(command, testedUnits(run));
    if (owner !== void 0 && owner.id !== env && (owner.unit.dir ?? unit.dir) !== void 0) return false;
    const argv = singleSimpleCommand(command);
    const files = argv && matchTemplate(unit.run_file, argv)?.files;
    return files?.some((given) => posix7.join(unit.dir ?? "", given) === file) === true;
  });
}
var isChecked = (run, number) => accepted(run, `tests_run${number}_ok`) || accepted(run, `tests_run${number}_missing`);
function uncoveredTests(run, number, harnessTestReplaces) {
  const mark = `tests_run${number}`;
  const record2 = `${RUNS}/${mark}.md`;
  if (accepted(run, `${mark}_ok`)) return [];
  if (accepted(run, `${mark}_missing`)) return read(run, record2).split("\n").filter(Boolean);
  const listed = listedTests(run);
  const commands = listed.length === 0 ? [] : gateCommandsRun(run);
  const missing = listed.filter((file) => !isCovered(run, file, commands, harnessTestReplaces));
  if (missing.length > 0) write(run, record2, `${missing.join("\n")}
`);
  accept(run, `${mark}_${missing.length > 0 ? "missing" : "ok"}`);
  return missing;
}

// scripts/orchestrate/command-log.ts
import { spawnSync as spawnSync4 } from "node:child_process";
var TAIL_LINES = 40;
function runLogged(run, command, log) {
  const ran = spawnSync4("bash", ["-c", command], { cwd: run.cwd, encoding: "utf8", maxBuffer: OUTPUT_MAX_BUFFER });
  if (ran.status === 0) return true;
  write(run, log, `${ran.stdout}${ran.stderr}`);
  return false;
}
function failureText(run, command, log) {
  const tail = read(run, log).trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
  return `${command}
${tail}
(whole output: ${log})`;
}

// scripts/orchestrate/dist-build.ts
function failure(run, command, log) {
  return new Stop(`dist_build failed: ${failureText(run, command, log)}`, "early", { failed: "dist_build" });
}
function buildDist(run, number) {
  const command = run.binding.tests.verification.dist_build;
  if (command === void 0 || command === "none") return;
  const mark = `dist_build_run${number}`;
  const log = `${RUNS}/${mark}.log`;
  if (accepted(run, `${mark}_failed`)) throw failure(run, command, log);
  if (accepted(run, mark)) return;
  if (runLogged(run, command, log)) return accept(run, mark);
  accept(run, `${mark}_failed`);
  throw failure(run, command, log);
}

// scripts/orchestrate/fix-numbers.ts
var FAMILIES = {
  fix: / — fix(?: (\d+)b?|(\d+)b?-tests) \([^()]*\)$/gm,
  "fix after approval": / — fix after approval (\d+) \([^()]*\)$/gm,
  "fix-tests": / — fix-tests(\d+) \([^()]*\)$/gm
};
var highest = (text, pattern) => Math.max(0, ...[...text.matchAll(pattern)].map((match) => Number(match[1] ?? match[2])));
function nextFree(run, family, given) {
  const subjects = gitOut(run, "log", "--format=%s", `${blockStart(run)}..HEAD`);
  return Math.max(highest(subjects, FAMILIES[family]), highest(given.join("\n"), new RegExp(`^${family} \\d+ (\\d+)$`, "gm"))) + 1;
}
function fixNumber(run, family, round) {
  const branch = `branch ${currentBranchName(run)}`;
  const [header, ...lines] = read(run, FIX_NUMBERS).split("\n");
  const given = header === branch ? lines.filter(Boolean) : [];
  const key = `${family} ${round} `;
  const resume = resumed(run);
  const kept = resume ? given.find((line) => line.startsWith(key)) : void 0;
  if (kept !== void 0) return Number(kept.slice(key.length));
  const number = resume ? nextFree(run, family, given) : round;
  const others = given.filter((line) => !line.startsWith(key));
  write(run, FIX_NUMBERS, `${[branch, ...others, `${key}${number}`].join("\n")}
`);
  return number;
}

// scripts/orchestrate/verification.ts
function presentFiles(run) {
  const files = unique(run.files);
  const present = files.filter((file) => has(run, file));
  return present.length === 0 && files.length > 0 ? ["None (the block only deletes files)"] : present;
}
function verifyLaunch(run, { name, report, envs, extra = [] }) {
  return {
    role: "verify-runner",
    name,
    report,
    text: () => {
      const digests = digested(run, envs).map((id) => digestOf(run.change, id));
      const launch = template(run, "verify-runner", { report, digest: digests.join("\nDigest: ") });
      return [
        (digests.length === 0 ? launch.replace(/^Digest: *\n/m, "") : launch).trimEnd(),
        `Environments: ${envs.join(", ")}`,
        `Base branch: ${baseBranch(run)}`,
        ...list("Created/Modified files of the block", presentFiles(run)),
        ...extra
      ].join("\n");
    }
  };
}
function foreignOnly(run, reports) {
  const changed = changedSince(run, blockStart(run));
  const failing = reports.filter((report) => failedRows(read(run, report)).length > 0);
  const accepts = [];
  for (const report of failing) {
    const text = read(run, report);
    const solo = soloFiles(text);
    if (solo.length === 0 || solo.some((item) => !item.alone || changed.includes(item.file))) return null;
    for (const command of failedRows(text)) for (const item of solo) accepts.push([command, item.file]);
  }
  return accepts;
}
function verificationNumber(run, label) {
  if (label === void 0) return run.verifyRuns + 1;
  const marks = verificationMarks(metrics(run));
  const own = marks.find((mark) => mark.label === label && !run.takenVerifications.has(mark.number));
  if (own) return own.number;
  let number = run.verifyRuns + 1;
  while (marks.some((mark) => mark.number === number)) number += 1;
  return number;
}
function takeVerification(run, label) {
  const number = verificationNumber(run, label);
  run.verifyRuns = Math.max(run.verifyRuns, number);
  if (label === void 0) return number;
  run.takenVerifications.add(number);
  accept(run, `${label}_verification${number}`);
  return number;
}
function harnessReplacement(run, envs) {
  const { verification } = run.binding.tests;
  const reduced = harnessCommandWithoutTest(verification);
  const runElsewhere = run.binding.environments.some(
    (environment2) => envs.includes(environment2.id) && gateCommands(environment2).includes(verification.harness_test ?? "")
  );
  return reduced !== void 0 && runElsewhere ? [`Command replacement: run \`${reduced}\` instead of \`${verification.harness}\`.`] : [];
}
function affectedTests(run, id) {
  const unit = unitOf(run, id);
  if (unit === void 0 || unit.run !== void 0) return [];
  return listedTests(run).filter((file) => envOfTest(run, file) === id);
}
function verificationLaunches(run, envs, number) {
  return envs.map((id) => {
    const launch = verifyLaunch(run, { name: `verify_run${number}_${id}`, report: `${RUNS}/verify_none_run${number}_${id}.md`, envs: [id] });
    const extra = () => [
      "The suites of the test kinds are not run by this runner.",
      `Re-run: ${number > 1 ? "yes" : "no"}`,
      ...id === HARNESS_ENVIRONMENT_ID ? harnessReplacement(run, envs) : [],
      ...list("Affected test files", affectedTests(run, id))
    ];
    return { ...launch, text: () => [launch.text(), ...extra()].join("\n") };
  });
}
function acceptForeign(run, number, accepts) {
  if (has(run, answerFile(`flaky_run${number}`))) return;
  for (const [command, file] of accepts) {
    if (hasVerifyAccept(metrics(run), acceptedCommand(run.cwd, command), file)) continue;
    ops(run, "verify-accept", command, file);
  }
  halt(run, {
    id: "verify-flaky",
    title: `run ${number} failed only on files foreign to the block that pass alone: record them, then write ${answerFile(`flaky_run${number}`)}`,
    fragments: ["verify-fail"],
    notes: accepts.map(([command, file]) => `Foreign \xABpasa solo\xBB: ${file} (${command})`)
  });
}
function runEnvironments(run, number, requested) {
  if (!isChecked(run, number)) return requested;
  const launched = new RegExp(`^launch verify_run${number}_(\\S+) 1$`, "gm");
  return [...metrics(run).matchAll(launched)].map((match) => match[1]);
}
function verifyRun(run, requested, label) {
  const number = takeVerification(run, label);
  const envs = runEnvironments(run, number, requested);
  buildDist(run, number);
  const launches = verificationLaunches(run, envs, number);
  launchMissing(run, { id: "verify", title: `verification run ${number}` }, launches);
  const reports = launches.map((launch) => launch.report);
  const red3 = envs.filter((_, index) => failedRows(read(run, reports[index])).length > 0);
  const uncovered = uncoveredTests(run, number, harnessReplacement(run, envs).length > 0);
  const accepts = red3.length > 0 ? foreignOnly(run, reports) : null;
  if (accepts !== null) acceptForeign(run, number, accepts);
  const broken = accepts === null ? red3 : [];
  const failed = unique([...broken, ...uncovered.map((file) => envOfTest(run, file))]);
  return { number, broken, failed, reports: reports.filter((report) => broken.length > 0 && failedRows(read(run, report)).length > 0) };
}
function plannedEnvironments(run) {
  const plan = requiredPlan(run);
  return plan.environments?.length ? plan.environments : unique(plan.entries.flatMap((entry2) => entry2.envs.map((env) => env.env)));
}
function environmentsTouched(run, files) {
  const planned = plannedEnvironments(run);
  const touched = unique(files.map((file) => environmentOfFile(run, file))).filter((id) => id !== void 0 && planned.includes(id));
  return touched.length === 0 || touched.includes("shared") ? planned : touched;
}
function verificationEnvironments(run, files) {
  return unique([...environmentsTouched(run, files), ...listedTests(run).map((file) => envOfTest(run, file))]);
}
function fixTarget(run, env) {
  const planned = plannedEnvironments(run);
  if (planned.includes(env)) return env;
  return planned.find((id) => run.files.some((file) => environmentOfFile(run, file) === id)) ?? planned[0];
}
function countFailure(run, number) {
  if (accepted(run, `verify_run${number}`)) return;
  ops(run, "verificationFailures+1");
  accept(run, `verify_run${number}`);
}
function retry(run, { number, broken, reports }) {
  if (broken.length === 0) return [];
  const targets = unique(broken.map((env) => fixTarget(run, env)));
  const slots = targets.map((env) => {
    const suffix = targets.length > 1 ? `_${env}` : "";
    const name = `fix-tests${number}${suffix}`;
    return testFailureSlot(run, { name, stem: name, env, runNumber: number, reports });
  });
  const entry2 = lastEntry(run);
  const batch = `fix-tests${fixNumber(run, "fix-tests", number)}`;
  return developers(
    run,
    { id: "fix-tests", title: `verification run ${number} failed: one retry` },
    slots,
    (result) => acceptDeveloper(run, result, { entry: entry2, batch, phase: "fix-tests" })
  );
}
function verifyWithRetry(run, envs, label) {
  const first = verifyRun(run, envs, label);
  if (first.failed.length === 0) return;
  countFailure(run, first.number);
  const files = retry(run, first);
  const second = verifyRun(run, unique([...verificationEnvironments(run, files), ...first.failed]), label);
  if (second.failed.length === 0) return;
  countFailure(run, second.number);
  throw new Stop(`verification run ${second.number} failed again after its retry`, "early", { fragments: ["verify-fail"] });
}

// scripts/orchestrate/final-run.ts
var sessionless = (kind) => kind.in_session === false;
function kindFiles(run, files, selected = sessionless) {
  return testKinds(run.binding).filter(selected).flatMap((kind) => files.filter((file) => has(run, file) && kind.files.some((glob) => posix8.matchesGlob(file, glob))));
}
var publishesCaptures = (run) => configured(run.binding.ci.ui_evidence?.branch) !== void 0;
function captureFiles(run, files) {
  if (!publishesCaptures(run)) return [];
  return unique(kindFiles(run, files, (kind) => kind.captures === true));
}
function chosenFiles(run, answer) {
  return read(run, answer).split("\n").map((line) => line.replace(/^\s*-\s*/, "").trim()).filter((line) => line !== "" && line !== "None" && has(run, line));
}
var hasSessionlessKinds = (run) => testKinds(run.binding).some((kind) => !kind.in_session);
var SKIPPED_PREFIX = "skipped \u2014 ";
var skippedFinalRun = (run) => `${SKIPPED_PREFIX}no test kind ${testKinds(run.binding).length === 0 ? "declared" : "affected"}`;
function finalRunLine(run) {
  if (run.finalRun) return run.finalRun;
  return kindFiles(run, unique(run.files)).length === 0 ? skippedFinalRun(run) : "not run \u2014 the run ended without delivery";
}
function finalLaunch(run, { label, envs }, number, listed) {
  const name = `verify_${label}_final${number}`;
  const report = `${RUNS}/verify_none_${label.replace("fix", "r")}_final${number}.md`;
  return verifyLaunch(run, { name, report, envs, extra: ["Final-run mode.", ...list("Files", listed)] });
}
function filesOfRound(run, label) {
  if (!hasSessionlessKinds(run)) return [];
  const answer = answerFile(`run_${label}`);
  if (!has(run, answer))
    halt(run, {
      id: "fix-round-run",
      title: `list in ${answer} the files the test-impact skill maps to the fix (one per line, or None)`,
      fragments: ["deliver"]
    });
  return unique([...kindFiles(run, unique(run.files)), ...chosenFiles(run, answer)]);
}
function fixFailedRun(run, { label, envs }, batch, report) {
  const slot = testFailureSlot(run, { name: `${label}-tests`, stem: `${label}-tests`, env: envs[0], runNumber: 1, reports: [report] });
  developers(
    run,
    { id: "fix-tests", title: `the run of ${label} failed` },
    [{ ...slot, owned: envs }],
    (result) => acceptDeveloper(run, result, { entry: lastEntry(run), batch: `${batch.replace(" ", "")}-tests`, phase: "fix-tests" })
  );
}
function finalRunOfRound(run, { label, batch }) {
  const files = filesOfRound(run, label);
  if (files.length === 0) return;
  const round = { label, envs: environmentsTouched(run, files) };
  launchMissing(run, { id: "fix-round-run", title: `test kind run of ${label}` }, [finalLaunch(run, round, 1, files)]);
  const first = finalLaunch(run, round, 1, files).report;
  if (failedRows(read(run, first)).length === 0) return;
  fixFailedRun(run, round, batch, first);
  const rerun = finalLaunch(run, round, 2, failedFiles(read(run, first), files));
  launchMissing(run, { id: "fix-round-run", title: `re-run of the failed files of ${label}` }, [rerun]);
}

// scripts/orchestrate/fix.ts
function fixListIds(run, path6) {
  return unique([...read(run, path6).matchAll(/^\s*-\s*(F\d+)\b/gm)].map((match) => match[1]));
}
function accountedIds(run, path6) {
  const registered = registeredIds(metrics(run));
  const out = [...read(run, path6).matchAll(/^[ \t]*Out:[ \t]*(F\d+)[ \t]+(?:([fq]\d+)\b|issue[ \t]+\S+)/gm)].filter(([, , entry2]) => entry2 === void 0 || registered.includes(entry2)).map((match) => match[1]);
  return [...fixListIds(run, path6), ...out];
}
function snapshotOf(run, path6) {
  const recorded = read(run, path6).match(/^Snapshot: (\S+)/m)?.[1];
  if (recorded) return recorded;
  const snapshot = gitOut(run, "stash", "create") || gitOut(run, "rev-parse", "HEAD");
  append(run, path6, `
Snapshot: ${snapshot}
`);
  return snapshot;
}
function fixText(run, { env, items, fix, intent, high }, { report, answers, owed }) {
  const captures = items.filter((item) => item.category === "Design").map((item) => item.file);
  return [
    template(run, "fix", { report, digest: digestOf(run.change, env) }).trimEnd(),
    `Environment: ${env}`,
    `Task: ${requiredPlan(run).entries.map((entry2) => entry2.id).join(", ")}; none \u2014 the fix list below`,
    ...items.length > 0 ? [`Findings: ${fix.source}`] : [],
    ...list(
      "Fix list",
      items.map((item) => `${item.id} ${item.severity}${item.repro ? ` \u2014 repro: ${item.repro}` : ""}`)
    ),
    `Fix list notes: ${fix.listPath}`,
    `risk: ${high ? `high; intent path ${intent}` : "normal"}`,
    ...captures.length > 0 && designReference(run, env) ? ["UI batch", ...list("Captures", captures)] : [],
    ...owedList(owed),
    ...list("Decisions of the orchestrator", answers),
    ...pointers(planEnvs(run, env))
  ].join("\n");
}
function fixSlot(run, fix, { env, several, items }) {
  const suffix = several ? `_${env}` : "";
  const name = `${fix.label}${suffix}`;
  const high = /risk: high/.test(read(run, fix.listPath));
  const intent = `${RUNS}/intent_none_${name}.md`;
  return {
    name,
    stem: name,
    env,
    intents: high ? [intent] : [],
    text: (input) => fixText(run, { env, items, fix, intent, high }, input)
  };
}
function environmentOfItem(run, item, planned) {
  const design = item.sources?.find((source) => source.startsWith("design_"))?.slice(7).replace(/-g\d+$/, "");
  return digested(run, [environmentOfFile(run, item.file), design])[0] ?? planned[0];
}
function fixSlots(run, fix) {
  const ids = fixListIds(run, fix.listPath);
  const items = fix.findings.filter((finding) => ids.includes(finding.id));
  const planned = environmentsTouched(
    run,
    items.map((item) => item.file)
  );
  const envOfItem = (item) => environmentOfItem(run, item, planned);
  const envs = items.length > 0 ? unique(items.map(envOfItem)) : planned;
  return envs.map((env) => fixSlot(run, fix, { env, several: envs.length > 1, items: items.filter((item) => envOfItem(item) === env) }));
}
function fixRound(run, fix) {
  const { label, batch, listPath } = fix;
  snapshotOf(run, listPath);
  if (!accepted(run, `${label}_started`)) {
    ops(run, "fixRounds+1");
    accept(run, `${label}_started`);
  }
  const files = developers(
    run,
    { id: "fix", title: `fix round ${label}` },
    fixSlots(run, fix),
    (result) => acceptDeveloper(run, result, { entry: lastEntry(run), batch, phase: "fix" })
  );
  verifyWithRetry(run, verificationEnvironments(run, files), label);
  return { files, snapshot: snapshotOf(run, listPath) };
}

// scripts/orchestrate/result.ts
import { homedir } from "node:os";

// scripts/run-metrics/format.ts
var MINUTE_MS = 6e4;

// scripts/run-metrics/events.ts
var PHASES2 = ["plan", "implement", "verify", "review", "deliver"];
var MILESTONE_START = "start";
var PHASE_MILESTONE_LINE = new RegExp(`^(${PHASES2.join("|")}) (start|end) (\\S+)$`);
function parseMilestoneLine(line) {
  const match = PHASE_MILESTONE_LINE.exec(line.trim());
  const time = match === null ? Number.NaN : Date.parse(match[3]);
  if (match === null || !Number.isFinite(time)) return null;
  const [, phase, edge, at] = match;
  return { phase, edge, at, time };
}

// scripts/run-metrics/metrics-file.ts
var IDENTITY_KEYS2 = ["issue", "change", "lane", "size", "context", "harnessVersion"];
var ENVIRONMENTS_KEY = "environments";
var COUNT_KEYS = ["fixRounds", "verificationFailures"];
var DERIVED_COUNT_KEYS = ["reviewRounds", "decisions", "doubts", "followUps", "openDoubts", "openFollowUps"];
var ENTRY_LINE = /^(decision|followup|doubt) ([dfq]\d+)$/;
var CLOSE_LINE = /^close ([dfq]\d+) \S+$/;
var VERDICT_KEY = "verdict";
var END_REASON_KEY = "end";
var KEY_VALUE_LINE = /^(\S+) (.+)$/;
var INTEGER_TEXT = /^\d+$/;
var ENVIRONMENT_SEPARATOR = /[\s,]+/;
var ROUND_EDGE_LINE = /^round (\d+) (\S+) (start|end) (\S+)$/;
var ROUND_FINDINGS_LINE = /^round (\d+) findings critical=(\d+) warning=(\d+) confirmed=(\d+) refuted=(\d+)$/;
var ROUND_LENS_LINE = /^round (\d+) lens (\S+) critical=(\d+) warning=(\d+)$/;
var METRICS_LINE_READERS = [readMilestoneLine, readRoundLine, readKeyValueLine];
function emptyMetrics() {
  return {
    ...Object.fromEntries(IDENTITY_KEYS2.map((key) => [key, null])),
    environments: null,
    verdict: null,
    endReason: null,
    phases: Object.fromEntries(PHASES2.map((phase) => [phase, { start: null, end: null }])),
    counts: Object.fromEntries([...COUNT_KEYS, ...DERIVED_COUNT_KEYS].map((key) => [key, 0])),
    rounds: /* @__PURE__ */ new Map()
  };
}
function readMilestoneLine(metrics2, line) {
  const milestone = parseMilestoneLine(line);
  if (milestone === null) return false;
  const { phase, edge, at } = milestone;
  const span = metrics2.phases[phase];
  if (span === void 0) return false;
  if (edge !== MILESTONE_START) span.end = at;
  else if (span.start === null) span.start = at;
  return true;
}
function roundEntry(metrics2, number) {
  const n = Number(number);
  const known = metrics2.rounds.get(n);
  if (known !== void 0) return known;
  const round = { n, kind: null, start: null, end: null, critical: 0, warning: 0, confirmedCritical: 0, refuted: 0, byLens: {} };
  metrics2.rounds.set(n, round);
  return round;
}
function readFindingsLine(metrics2, line) {
  const findings = ROUND_FINDINGS_LINE.exec(line);
  if (findings === null) return false;
  const [, number, critical, warning, confirmed, refuted] = findings;
  Object.assign(roundEntry(metrics2, number), {
    critical: Number(critical),
    warning: Number(warning),
    confirmedCritical: Number(confirmed),
    refuted: Number(refuted)
  });
  return true;
}
function readLensLine(metrics2, line) {
  const lens = ROUND_LENS_LINE.exec(line);
  if (lens === null) return false;
  const [, number, name, critical, warning] = lens;
  roundEntry(metrics2, number).byLens[name] = { critical: Number(critical), warning: Number(warning) };
  return true;
}
function readEdgeLine(metrics2, line) {
  const edge = ROUND_EDGE_LINE.exec(line);
  if (edge === null) return false;
  const [, number, kind, side, at] = edge;
  const round = roundEntry(metrics2, number);
  round.kind = kind;
  if (side !== MILESTONE_START) round.end = at;
  else if (round.start === null) round.start = at;
  return true;
}
function readRoundLine(metrics2, line) {
  return readFindingsLine(metrics2, line) || readLensLine(metrics2, line) || readEdgeLine(metrics2, line);
}
function isIdentityKey(key) {
  return IDENTITY_KEYS2.includes(key);
}
function environmentsOf2(value) {
  return value.split(ENVIRONMENT_SEPARATOR).filter((environment2) => environment2 !== "");
}
function readKeyValueLine(metrics2, line) {
  const match = KEY_VALUE_LINE.exec(line);
  if (match === null) return false;
  const [, key, value] = match;
  if (COUNT_KEYS.includes(key) && INTEGER_TEXT.test(value)) metrics2.counts[key] = Number(value);
  else if (key === VERDICT_KEY) metrics2.verdict = value;
  else if (key === END_REASON_KEY) metrics2.endReason = value;
  else if (key === ENVIRONMENTS_KEY) metrics2.environments = environmentsOf2(value);
  else if (isIdentityKey(key)) metrics2[key] = value;
  return true;
}
function registeredEntries(text) {
  const lines = (text ?? "").split("\n").map((line) => line.trim());
  const closed = new Set(lines.map((line) => CLOSE_LINE.exec(line)?.[1]).filter(Boolean));
  return lines.map((line) => ENTRY_LINE.exec(line)).filter((match) => match !== null).map((match) => {
    const [, kind, id] = match;
    return { kind, id, closed: closed.has(id) };
  });
}
function parseMetricsFile(text) {
  const metrics2 = emptyMetrics();
  const lines = (text ?? "").split("\n").map((line) => line.trim());
  for (const line of lines) METRICS_LINE_READERS.some((read2) => read2(metrics2, line));
  const entries2 = registeredEntries(text);
  const rounds = [...metrics2.rounds.values()];
  metrics2.counts.reviewRounds = rounds.filter((round) => round.end !== null).length;
  metrics2.counts.decisions = entries2.filter(({ kind }) => kind === "decision").length;
  const doubts = entries2.filter(({ kind }) => kind === "doubt");
  const followUps = entries2.filter(({ kind }) => kind === "followup");
  metrics2.counts.doubts = doubts.length;
  metrics2.counts.followUps = followUps.length;
  metrics2.counts.openDoubts = doubts.filter(({ closed }) => !closed).length;
  metrics2.counts.openFollowUps = followUps.filter(({ closed }) => !closed).length;
  return { ...metrics2, rounds: rounds.sort((left, right) => left.n - right.n) };
}

// scripts/run-metrics/cli.ts
import { readFileSync as readFileSync6 } from "node:fs";
var ENTRIES_COMMAND = "entries";
var EXIT_OK = 0;
var EXIT_FAILURE = 1;
var USAGE = [
  "usage: node .agent-factory/bin/run-metrics.mjs [--json] [--prices <file>]",
  "       node .agent-factory/bin/run-metrics.mjs tokens <events log> <metrics file> [--codex] [--table]",
  "       node .agent-factory/bin/run-metrics.mjs block <events log> <metrics file> [--codex] [--base <ref> | --worktree]",
  "       node .agent-factory/bin/run-metrics.mjs section <events log> <metrics file> [--codex] [--base <ref> | --worktree]",
  "       node .agent-factory/bin/run-metrics.mjs entries <metrics file> <doubts|decisions|follow-ups>",
  "       node .agent-factory/bin/run-metrics.mjs diff --base <ref> | --worktree",
  "       node .agent-factory/bin/run-metrics.mjs context <events log> <agent id> [--threshold <n>]"
].join("\n");
function readOptionalText(file) {
  try {
    return readFileSync6(file, "utf8");
  } catch {
    return null;
  }
}

// scripts/run-metrics/entry-commands.ts
import { dirname as dirname4, resolve as resolve5 } from "node:path";

// scripts/run-metrics-block.ts
var IDLE_GAP_MS = 10 * MINUTE_MS;

// scripts/run-metrics/entry-commands.ts
function entriesHeadings(binding) {
  return {
    doubts: { heading: "## Doubts", kind: "doubt" },
    decisions: { heading: "## Decisions", kind: "decision" },
    "follow-ups": { heading: `## ${resolveProjectKey(binding, "reports.sections.follow_ups")}`, kind: "followup" }
  };
}
var failure2 = (message) => ({ code: EXIT_FAILURE, text: `run-metrics: ${message}
` });
function entryBodies(root, metricsFile, metricsText, kind) {
  const open = registeredEntries(metricsText).filter((entry2) => entry2.kind === kind && (kind === "decision" || !entry2.closed));
  const bodies = [];
  for (const { id } of open) {
    const text = readOptionalText(resolve5(root, dirname4(metricsFile), `entry_${id}.md`));
    if (text === null) return { missing: id };
    bodies.push({ text: text.trimEnd(), whatChange: kind === "doubt" && text.split("\n")[0].includes("what-change") });
  }
  return { ordered: [...bodies.filter(({ whatChange }) => whatChange), ...bodies.filter(({ whatChange }) => !whatChange)] };
}
function entriesResult(root, binding, metricsFile, operand) {
  const headings = entriesHeadings(binding);
  if (!Object.hasOwn(headings, operand)) return failure2(`unknown ${ENTRIES_COMMAND} operand "${operand}": use doubts, decisions or follow-ups`);
  const metricsText = readOptionalText(resolve5(root, metricsFile));
  if (metricsText === null) return failure2(`could not read the metrics file ${metricsFile}`);
  const { heading, kind } = headings[operand];
  const { ordered, missing } = entryBodies(root, metricsFile, metricsText, kind);
  if (ordered === void 0) return failure2(`missing entry file entry_${missing}.md next to ${metricsFile}`);
  const body = ordered.length === 0 ? resolveProjectKey(binding, "reports.none") : ordered.map(({ text }) => text).join("\n\n");
  return { code: EXIT_OK, text: `${heading}

${body}
` };
}

// scripts/orchestrate/review-inputs.ts
function latestVerifyReports(run) {
  const latest = /* @__PURE__ */ new Map();
  for (const path6 of runFiles(run, /^verify_none_run\d+_[a-z0-9-]+\.md$/)) {
    const [, number, env] = path6.match(/run(\d+)_([a-z0-9-]+)\.md$/);
    if ((latest.get(env)?.number ?? 0) < Number(number)) latest.set(env, { number: Number(number), path: path6 });
  }
  return [...[...latest.values()].map((item) => item.path), ...runFiles(run, /^verify_none_r\d+_final\d+\.md$/)];
}
function entries(run, kind) {
  try {
    const { code, text } = entriesResult(run.cwd, run.binding, METRICS, kind);
    return code === EXIT_OK ? text.trim() : `${kind}: unavailable (${text.trim()})`;
  } catch (error) {
    return `${kind}: unavailable (${error.message})`;
  }
}
function specBlock(run, change) {
  const spec = read(run, `${RUNS}/spec_${change}.md`).trim();
  const body = run.afterApproval ? `No change spec: change after approval of ${change}; conformance was checked when the block was approved.` : spec || "No change spec: none was recorded; the ## Intent of the digest is the reference.";
  return ["--- CHANGE SPEC ---", body, "--- END CHANGE SPEC ---"];
}
function claimsBlock(run) {
  if (run.change !== "none") return [];
  return ["--- ORCHESTRATOR CLAIMS ---", `Plan: ${PLAN}`, entries(run, "decisions"), entries(run, "doubts"), "--- END ORCHESTRATOR CLAIMS ---"];
}
function resultsBlock(run) {
  if (run.change !== "none") return [];
  return ["--- TEST RESULTS ---", "Status: PASS", `Verify reports: ${latestVerifyReports(run).join(", ") || "none"}`, "--- END TEST RESULTS ---"];
}
var devReports = (run) => run.change === "none" ? runFiles(run, /^dev_none_.+\.md$/) : [];
function digestSkills(run, envs) {
  const lines = envs.flatMap(
    (id) => (read(run, digestOf(run.change, id)).split(/^## Skills\s*$/m)[1]?.split(/^(?:## |--- )/m)[0] ?? "").trim().split("\n")
  );
  const listed = unique(lines.filter(Boolean));
  return ["## Skills", ...listed.length === 0 ? ["None"] : listed];
}
var skillsOf = (run, envs) => run.change === "none" ? pointers(envs.flatMap((id) => planEnvs(run, id))) : digestSkills(run, envs);
function reviewContext(run) {
  const context = run.change === "none" ? "" : read(run, `${RUNS}/context_${run.change}.md`).trim();
  return context === "" ? [] : [context];
}
function stillRed(run, round) {
  if (run.change !== "none" || round === 1) return [];
  const finals = new RegExp(`^verify_none_(r${round - 1}b?|handback\\d+)_final2\\.md$`);
  return runFiles(run, finals).flatMap((path6) => failedRows(read(run, path6)).map((command) => `Final run still red: ${command} (${path6})`));
}
var developerReports = (run) => list("Developer reports", devReports(run));

// scripts/orchestrate/panel-scope.ts
import { createHash } from "node:crypto";
import { existsSync as existsSync13, readFileSync as readFileSync7 } from "node:fs";
import { join as join16 } from "node:path";
var ARTBOARDS_PER_GROUP = 6;
function designGroups(run, change, envs) {
  const total = Math.ceil(boardCount(run, change) / ARTBOARDS_PER_GROUP);
  return envs.filter((id) => environment(run, id)?.ui !== void 0).flatMap((id) => Array.from({ length: total }, (_, position) => ({ env: id, group: position + 1, total })));
}
function roundFindings(run, change, round) {
  const text = read(run, `${RUNS}/review_${change}_r${round}.md`);
  const body = text.match(/^```json findings\n([\s\S]*?)\n```/m)?.[1];
  return body === void 0 ? [] : JSON.parse(body);
}
function captureChanged(run, report) {
  const sums = [...read(run, report).matchAll(/^([0-9a-f]{64})\s+\*?(\S+)/gm)];
  if (sums.length === 0) return true;
  return sums.some(([, sum, path6]) => {
    const file = join16(run.cwd, path6);
    return !existsSync13(file) || createHash("sha256").update(readFileSync7(file)).digest("hex") !== sum;
  });
}
function detectedEnvironments(run) {
  const first = runFiles(run, new RegExp(`^digest_${run.change}_[a-z0-9-]+\\.md$`))[0];
  const id = first?.match(/_([a-z0-9-]+)\.md$/)?.[1];
  return id === void 0 ? [] : [id];
}
function holdingEnvironments(run, ids) {
  const holding = digested(run, unique(ids));
  return holding.length > 0 ? holding : detectedEnvironments(run);
}
var reportRound = (path6) => Number(path6.match(/_r(\d+)_/)?.[1]);
function needsDesignReview(run, change, previous, { env, group }) {
  const source = `design_${env}-g${group}`;
  if (previous.some((finding) => finding.sources.includes(source))) return true;
  const reports = runFiles(run, new RegExp(`^review_${change}_r\\d+_${source}\\.md$`));
  const latest = reports.sort((left, right) => reportRound(left) - reportRound(right)).at(-1);
  return latest !== void 0 && captureChanged(run, latest);
}
function panelScope(run, change, round, base) {
  const files = changedSince(run, base);
  const touched = digested(run, unique(files.map((file) => environmentOfFile(run, file))));
  const secured = (id) => environment(run, id)?.security_review === true;
  if (round === 1) {
    const reviewers2 = touched.length > 0 ? touched : detectedEnvironments(run);
    return { files, touched, reviewers: reviewers2, security: touched.some(secured), groups: designGroups(run, change, touched) };
  }
  const previous = roundFindings(run, change, round - 1);
  const open = previous.flatMap((finding) => [
    ...finding.sources.filter((source) => source.startsWith("reviewer_")).map((source) => source.slice("reviewer_".length)),
    environmentOfFile(run, finding.file)
  ]);
  const reviewers = holdingEnvironments(run, [...touched, ...open]);
  const security = touched.some(secured) || previous.some((finding) => finding.sources.includes("security"));
  const uiEnvs = environmentsOf(run.binding).map((entry2) => entry2.id);
  const groups = designGroups(run, change, uiEnvs).filter((group) => needsDesignReview(run, change, previous, group));
  return { files, touched, reviewers, security, groups };
}

// scripts/orchestrate/result.ts
var REVERT = `${RUNS}/revert_none.md`;
function migrationFolders(run) {
  const folder = run.binding.migrations?.folder;
  if (!folder || folder === "none") return [];
  return unique(
    changedSince(run, blockStart(run)).filter((file) => file.startsWith(folder)).map((file) => file.slice(0, folder.length) + file.slice(folder.length).split("/")[0]).filter((path6) => path6 !== run.binding.migrations?.lock_file)
  );
}
function revertLaunch(run, folders) {
  const start = blockStart(run);
  const env = environmentOfFile(run, `${folders[0]}/x`) ?? requiredPlan(run).environments?.[0];
  return {
    role: "revert-planner",
    name: "revert",
    report: REVERT,
    text: () => [
      template(run, "revert-planner", { report: REVERT, digest: digestOf(run.change, env) }).trimEnd(),
      `Base: ${baseRef(run)} (merge-base ${start})`,
      ...list("Migration folders", folders)
    ].join("\n")
  };
}
function revertPlanner(run) {
  const folders = migrationFolders(run);
  if (folders.length === 0) return;
  try {
    launchMissing(run, { id: "rollback", title: "assess the migrations", fragments: ["migrations"] }, [revertLaunch(run, folders)]);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    register(run, "decision", "Rollback: not assessed \u2014 the revert-planner left no report");
  }
}
function fixedAfterLastReview(run, end) {
  if (end !== "needs-decision") return [];
  return [fixList(`r${run.round}`), fixList(`r${run.round}b`)].flatMap((path6) => fixListIds(run, path6));
}
function openFindingLists(run, end) {
  const fixed2 = fixedAfterLastReview(run, end);
  const findings = roundFindings(run, "none", run.round);
  const linesOf = (wasFixed) => findings.filter((item) => fixed2.includes(item.id) === wasFixed).map((item) => `${item.id} ${item.severity} ${item.file}:${item.line} \u2014 ${item.claim}`);
  return [...list("Unresolved findings", linesOf(false)), ...list("Fixed after the last review, not reviewed again", linesOf(true))];
}
function rejectedFindings(run) {
  return runFiles(run, /^review_none_r\d+\.md$/).flatMap(
    (path6) => sectionOf(read(run, path6), "Rejected").split("\n").filter((line) => line.startsWith("- "))
  );
}
function metricsSection(run, start) {
  const events = run.binding.telemetry.events_log.replace(/^~/, homedir());
  const section2 = tool(run, ["./run-metrics.mjs", "./run-metrics.ts"], ["section", events, METRICS, "--base", start]);
  return section2.status === 0 ? section2.stdout.trim() : "## Metrics\nnot measured";
}
function rollbackSection(run) {
  if (!has(run, REVERT)) return [];
  const rollback = read(run, REVERT).split(/^### [^\n]*$/m).at(-1)?.trim();
  return [`## ${run.binding.reports?.sections?.rollback ?? "Rollback"}`, rollback ?? ""];
}
function planProse(run) {
  return read(run, PLAN).replace(/\r/g, "").replace(PLAN_BLOCK, "").replace(/^# .*\n/, "").trim();
}
var planEntryLines = (run) => requiredPlan(run).entries.map((entry2) => `${entry2.id} \u2014 ${entry2.summary}`).join("\n");
var planSection = (run) => run.plan ? ["## Plan", planProse(run) || planEntryLines(run)] : [];
var verdictLabel = (stop, end) => end === "approved" ? "APPROVED" : `unapproved \u2014 ${stop ?? end}`;
function summarySections(run, stop, end, start) {
  const doubts = entries(run, "doubts");
  const first = doubts.includes("what-change");
  return [
    read(run, SUMMARY).trim(),
    ...end === "approved" ? [] : [`Run ended unapproved \u2014 ${stop ?? end} (round ${run.round})`],
    ...first ? [doubts] : [],
    ...planSection(run),
    entries(run, "decisions"),
    ...first ? [] : [doubts],
    entries(run, "follow-ups"),
    "## Changes",
    `${gitOut(run, "diff", "--stat", start)}
${gitOut(run, "status", "--short")}`.trim()
  ];
}
function writeResult(run, { stop, end }) {
  const start = blockStart(run);
  const branch = currentBranchName(run);
  const section2 = metricsSection(run, start);
  const rollback = rollbackSection(run);
  const text = [
    ...summarySections(run, stop, end, start),
    "## Verification",
    latestVerifyReports(run).join(", ") || "None",
    "## Review",
    `Verdict: ${verdictLabel(stop, end)}`,
    ...list("Rejected findings", rejectedFindings(run)),
    ...end === "approved" ? [] : openFindingLists(run, end),
    ...rollback,
    section2,
    "## deliver-pr Inputs",
    "- Change: none",
    `- **Base**: ${baseBranch(run)}`,
    `- **Push target**: ${branch}`,
    `- Block verdict: ${verdictLabel(stop, end)} (rounds: ${parseMetricsFile(metrics(run)).counts.reviewRounds})`,
    `Final run: ${finalRunLine(run)}`,
    "## Commits",
    run.afterApproval ? run.afterPanel.join("\n") || "None" : "None"
  ].join("\n\n");
  write(run, RESULT, `${text}
`);
}

// scripts/orchestrate/end-run.ts
var deliverName = (turn) => turn === 1 ? "deliver" : `deliver-r${turn}`;
var nextEndRun = (run) => `end_run${run.verifyRuns + 1}`;
function endRun(run) {
  accept(run, nextEndRun(run));
  verifyWithRetry(run, verificationEnvironments(run, run.files));
}
function isEndRun(run, turn) {
  if (accepted(run, nextEndRun(run))) return true;
  const lines = metrics(run).split("\n");
  const delivery = lines.findIndex((line) => line.startsWith(launchPrefix(`${deliverName(turn)} `)));
  return lines.slice(0, delivery + 1).some((line) => line.startsWith(launchPrefix(`verify_run${run.verifyRuns + 1}_`)));
}
function replayEndRuns(run, turn) {
  while (isEndRun(run, turn)) endRun(run);
}
function isAnswered(run, turn) {
  const name = deliverName(turn);
  return attempts(run, name) > 0 && has(run, answerFile(name));
}

// scripts/review-consolidate/model.ts
var idNumber = (id) => Number(id.slice(1));

// scripts/review-consolidate/decide.ts
function reopenedTwice(kept, previous, earlier) {
  const stillPrior = kept.filter((finding) => finding.prior && previous.some((item) => item.id === finding.id && item.prior));
  const reopenedAgain = kept.filter(
    (finding) => finding.reopens && earlier.some((item) => item.id === finding.reopens && (item.reopens || item.prior))
  );
  return [...new Set([...stillPrior, ...reopenedAgain].map((finding) => finding.id))].sort((left, right) => idNumber(left) - idNumber(right));
}

// scripts/orchestrate/verdicts.ts
function verdictOf(run, change, round) {
  return read(run, `${RUNS}/review_${change}_r${round}.md`).match(/^### Verdict: (\S+)/m)?.[1];
}
function reopened(run, change, round) {
  const previous = round > 1 ? roundFindings(run, change, round - 1) : [];
  const earlier = Array.from({ length: round - 1 }, (_, position) => roundFindings(run, change, position + 1)).flat();
  const twice = new Set(reopenedTwice(roundFindings(run, change, round), previous, earlier));
  return roundFindings(run, change, round).filter((finding) => twice.has(finding.id)).map((finding) => finding.id);
}
function describeVerdict(run, change, round) {
  return [
    `Result: ${RUNS}/review_${change}_r${round}.md`,
    ...roundFindings(run, change, round).map((item) => `${item.id} ${item.severity} ${item.category} ${item.file}:${item.line} \u2014 ${item.claim}`),
    `Verdict: ${verdictOf(run, change, round)}`,
    `Reopened twice: ${reopened(run, change, round).join(" ") || "none"}`
  ];
}

// scripts/orchestrate/terminal.ts
function recordEnd(run, end) {
  if (lastEnd(metrics(run)) === end) return null;
  const result = main([`end=${end}`], { cwd: run.cwd, now: run.now });
  return result.code === 0 ? null : result.stderr.trim();
}
function requireSummary(run, stop, fragments) {
  if (has(run, SUMMARY)) return;
  halt(run, {
    id: "summary",
    title: stop ? `stopped: ${stop}; write ${SUMMARY}` : `write ${SUMMARY}`,
    fragments: [...fragments, "summary"],
    notes: run.plan && /^round 1 /m.test(metrics(run)) ? describeVerdict(run, "none", run.round) : []
  });
}
var stoppedMark = (delivery) => `end_stopped${delivery}`;
var stoppedRun = (reason) => new Stop(reason, "early");
function stopRedRecord(run, delivery, reason) {
  write(run, STOPPED, `${reason}
`);
  accept(run, stoppedMark(delivery));
  throw stoppedRun(reason);
}
function throwRecordedStop(run, delivery) {
  if (!accepted(run, stoppedMark(delivery))) return;
  replayEndRuns(run, delivery);
  throw stoppedRun(read(run, STOPPED).trim());
}
function closeRun(run, { end, delivery }) {
  const approving = end === "approved" && Boolean(run.plan);
  const replayed = approving && isEndRun(run, delivery);
  if (replayed) replayEndRuns(run, delivery);
  let refusal = recordEnd(run, end);
  const isRed = () => approving && Boolean(refusal?.includes("verified green"));
  if (!replayed && isRed()) {
    endRun(run);
    replayEndRuns(run, delivery);
    refusal = recordEnd(run, end);
  }
  if (isRed()) stopRedRecord(run, delivery, refusal);
  if (refusal && end !== "early") throw new Refusal(refusal);
}
function terminal(run, ending, fragments = []) {
  if (run.plan) revertPlanner(run);
  if (ending.end === "approved") throwRecordedStop(run, ending.delivery);
  if (isAnswered(run, ending.delivery)) return replayEndRuns(run, ending.delivery);
  requireSummary(run, ending.stop, fragments);
  closeRun(run, ending);
  if (/^review start /m.test(metrics(run))) once(run, /^review end /m, "review:end");
  writeResult(run, ending);
}

// scripts/orchestrate/delivery.ts
var isAncestor = (run, commit, of = "HEAD") => git(run.cwd, ["merge-base", "--is-ancestor", commit, of]).status === 0;
function mergeOrHalt(run, ref, options2 = []) {
  if (isAncestor(run, ref)) return;
  const merged = git(run.cwd, ["merge", "--no-commit", "--no-edit", "--no-ff", ...options2, ref]);
  if (merged.status === 0 && git(run.cwd, ["commit", "--no-edit"]).status === 0) return;
  halt(run, {
    id: "base-merge",
    title: `the merge of ${ref} conflicts: resolve it through a fix round, then commit it`,
    fragments: ["deliver"],
    notes: [gitOut(run, "diff", "--name-only", "--diff-filter=U")]
  });
}
var fetchOrigin = (run, ref) => git(run.cwd, ["fetch", "--no-tags", "origin", ref]);
function updateBase(run) {
  if (gitOut(run, "remote") === "") return;
  fetchOrigin(run, baseBranch(run));
  mergeOrHalt(run, baseRef(run));
}
function requireRecord(run) {
  if (!has(run, METRICS)) throw new Refusal(`${METRICS} is missing: there is no run record to unstack`);
  const wrongBranch = checkRun(metrics(run), currentBranchName(run) || null);
  if (wrongBranch) throw new Refusal(wrongBranch);
}
function unstackBranch(run, blocker, merged) {
  requireRecord(run);
  const base = projectBase(run);
  if (gitOut(run, "remote") !== "") for (const ref2 of [base, blocker]) fetchOrigin(run, ref2);
  const ref = branchRef(run, base);
  if (!gitOut(run, "rev-parse", "--verify", "--quiet", `${blocker}^{commit}`)) throw new Refusal(`--blocker ${blocker} is not a known commit`);
  if (!isAncestor(run, merged, ref)) throw new Refusal(`--merged ${merged} is not in ${ref}`);
  if (!isAncestor(run, blocker, merged)) {
    mergeOrHalt(run, blocker);
    mergeOrHalt(run, `${merged}^`);
    mergeOrHalt(run, merged, ["-s", "ours"]);
  }
  mergeOrHalt(run, ref);
  ops(run, `base=${base}`);
  return ref;
}
var delivererReport = (turn) => `${RUNS}/deliver_none${turn === 1 ? "" : `-r${turn}`}.md`;
var finalReport = (final) => `${RUNS}/verify_none_${final}.md`;
function delivererLaunch(run, name, turn) {
  const report = delivererReport(turn);
  return {
    role: "deliverer",
    name,
    report,
    stale: [answerFile(name)],
    text: () => [
      template(run, "deliverer", { report, digest: "none" }).replace(/^Digest: none\n/m, "").trimEnd(),
      `Context: ${metrics(run).match(/^context (\S+)/m)?.[1] ?? "interactive"}`,
      `Result file: ${RESULT}`
    ].join("\n")
  };
}
function finalFiles(run) {
  const block2 = unique(run.files);
  const files = unique([...kindFiles(run, block2), ...captureFiles(run, block2)]);
  if (!hasSessionlessKinds(run)) return files;
  const answer = answerFile("final");
  if (!has(run, answer))
    halt(run, {
      id: "final-run",
      title: `list in ${answer} the impacted files the test-impact skill chooses (one per line, or None)`,
      fragments: ["deliver"]
    });
  return unique([...files, ...chosenFiles(run, answer)]);
}
function finalLaunch2(run, { name, report }, listed) {
  return {
    role: "verify-runner",
    name,
    report,
    text: () => {
      const environments = requiredPlan(run).environments;
      return [
        template(run, "final-run", { report, digest: environments.map((id) => digestOf(run.change, id)).join("\nDigest: ") }).trimEnd(),
        `Environments: ${environmentsTouched(run, listed).join(", ")}`,
        ...list("Created/Modified files of the block", presentFiles(run)),
        ...list("Files", listed)
      ].join("\n");
    }
  };
}
function clearCaptures(run, name, listed) {
  const cleared = `${name}_captures`;
  if (captureFiles(run, listed).length === 0 || accepted(run, cleared)) return;
  const issues = issuesOf(requiredPlan(run));
  const dir = run.binding.tests.ui_evidence_dir;
  if (dir) for (const file of listCaptures(run.cwd, { dir, issues }, ["--others", "--ignored", "--exclude-standard"])) remove(run, file);
  accept(run, cleared);
}
var HANDED_BACK_FINAL_RUN = /^\s*-\s*\W*(?:kind:\s*)?final-run\b/m;
function tookOverFinalRun(run, turn) {
  const report = delivererReport(turn);
  return status(run, deliverName(turn), report) === "done" || HANDED_BACK_FINAL_RUN.test(sectionOf(read(run, report), "Handback"));
}
function unresolvedFirstReport(run, turn) {
  const first = finalReport("final1");
  if (!run.finalRun?.includes(first)) return [];
  const earlier = Array.from({ length: turn - 1 }, (_, index) => index + 1);
  return earlier.some((previous) => tookOverFinalRun(run, previous)) ? [] : [first];
}
function deliverLaunches(run, state, name) {
  const turn = state.delivery;
  const deliverer = delivererLaunch(run, name, turn);
  const listed = finalFiles(run);
  const skippedBefore = run.finalRun?.startsWith(SKIPPED_PREFIX) === true;
  if (listed.length === 0) run.finalRun = skippedFinalRun(run);
  const again = turn > 1 && !skippedBefore;
  const recaptured = state.fixedAfterDelivery ? captureFiles(run, unique(run.files)) : [];
  const files = again ? recaptured : listed;
  if (files.length === 0) return { deliverer, launches: [deliverer] };
  const final = `final1${again ? `-r${turn}` : ""}`;
  const report = finalReport(final);
  clearCaptures(run, final, files);
  run.finalRun = `running \u2014 ${[...again ? unresolvedFirstReport(run, turn) : [], report].join(", ")}`;
  return { deliverer, launches: [deliverer, finalLaunch2(run, { name: final, report }, files)] };
}
function launchDelivery(run, state) {
  const turn = state.delivery;
  const name = deliverName(turn);
  if (turn === 1 && attempts(run, name) === 0) {
    updateBase(run);
    once(run, /^deliver start /m, "deliver:start");
  }
  const { deliverer, launches } = deliverLaunches(run, state, name);
  const delivered = status(run, deliverer.name, deliverer.report);
  const [, final] = launches;
  if (!isAnswered(run, turn)) writeResult(run, { stop: state.stop, end: state.end });
  if (delivered === "absent" || final !== void 0 && status(run, final.name, final.report) === "absent")
    launchMissing(run, { id: "deliver", title: "deliver the block" }, launches);
  return { report: deliverer.report, delivered };
}
function requireAnswer(run, turn, { report, delivered }) {
  const answer = answerFile(deliverName(turn));
  if (has(run, answer)) return answer;
  if (delivered === "done")
    halt(run, {
      id: "done",
      title: `print the Delivery summary of ${report}`,
      fragments: ["deliver", "pr-events"],
      last: true
    });
  halt(run, {
    id: "handback",
    title: `run the handback of ${report}: write its fix list in ${answer}`,
    fragments: ["deliver"]
  });
}
function deliver(run, state) {
  const turn = state.delivery;
  const launched = launchDelivery(run, state);
  const answer = requireAnswer(run, turn, launched);
  state.delivery += 1;
  run.afterApproval = true;
  state.fixedAfterDelivery = !/^Relaunch\b/m.test(read(run, answer));
  if (!state.fixedAfterDelivery) return;
  const batch = `fix after approval ${fixNumber(run, "fix after approval", turn)}`;
  const fix = { label: `handback${turn}`, batch, source: launched.report, listPath: answer, findings: [] };
  const done = fixRound(run, fix);
  const excluded = run.binding.ci.review_excluded_paths ?? [];
  const reviewable = done.files.filter((file) => !excluded.some((glob) => posix9.matchesGlob(file, glob)));
  if (state.end !== "approved" || reviewable.length === 0) return;
  if (!accepted(run, `${fix.label}_summary`)) {
    remove(run, SUMMARY);
    accept(run, `${fix.label}_summary`);
  }
  state.base = done.snapshot;
  state.round += 1;
  state.review = true;
}
function deliverStopped(run, state, error) {
  const stopped = { ...state, end: error.end, stop: error.reason };
  let { fragments } = error;
  for (; ; ) {
    const turn = stopped.delivery;
    try {
      terminal(run, stopped, fragments);
      if (run.noPr) return block(run, { id: "done", title: `stopped: ${stopped.stop}; present ${RESULT}`, last: true });
      deliver(run, stopped);
    } catch (failure3) {
      if (failure3 instanceof Stop) recordFailure(run, failure3);
      if (!(failure3 instanceof Stop) || stopped.delivery === turn) throw failure3;
      Object.assign(stopped, { end: failure3.end, stop: failure3.reason });
      ({ fragments } = failure3);
    }
  }
}

// scripts/orchestrate/reviewer-text.ts
function gapsOf(run, round) {
  const developed = devReports(run);
  return [
    .../* @__PURE__ */ new Set([
      ...developed.flatMap((path6) => issuesIn(read(run, path6))),
      ...developed.flatMap((path6) => markedLines(read(run, path6), "Handed on:")),
      ...stillRed(run, round)
    ])
  ];
}
function refutedByRepro(run) {
  return devReports(run).flatMap(
    (path6) => [...read(run, path6).matchAll(/^\| *(F\d+) *\| *([^|]+?) *\| *passes\b/gm)].map((match) => `Refuted by repro: ${match[1]} \u2014 ${match[2]}`)
  );
}
function newFiles(run) {
  const files = gitOut(run, "ls-files", "--others", "--exclude-standard").split("\n").filter((file) => file && !file.startsWith(RUNS));
  return files.join(", ") || "none";
}
function reReview(run, { round, base, diffPaths }) {
  const previous = `${RUNS}/review_${run.change}_r${round - 1}.md`;
  if (round <= 1 || !has(run, previous)) return [];
  return [
    "--- PREVIOUS REVIEW ---",
    `Round: ${round - 1}`,
    `Path: ${previous}`,
    "--- END PREVIOUS REVIEW ---",
    "--- FIX DIFF ---",
    `Command: git diff ${base} -- ${diffPaths}`,
    `Newly created files: ${newFiles(run)}`,
    "--- END FIX DIFF ---",
    ...refutedByRepro(run)
  ];
}
function reviewerText(run, review) {
  const { name, report, envs, diffPaths, base, round, rejected } = review;
  const digests = envs.map((id) => digestOf(run.change, id));
  const domains = envs.map((id) => `${id}: ${environment(run, id)?.domain_design_paths?.join(", ") || "none"}`);
  return [
    template(run, name, { report, digest: digests.join("\nDigest: ") }).trimEnd(),
    `Change: ${run.change}`,
    `Round: ${round}`,
    `Environment: ${envs.join(", ")}`,
    `Diff: git diff ${range(run, base)} --stat; git diff ${range(run, base)} -- ${diffPaths}; git status --short`,
    ...reviewContext(run),
    ...resultsBlock(run),
    ...developerReports(run),
    `Domain design paths: ${domains.join("; ")}`,
    ...specBlock(run, run.change),
    ...claimsBlock(run),
    ...reReview(run, review),
    ...list("Known gaps", gapsOf(run, round)),
    ...rejected ? [`${REJECTED}${rejected}`] : [],
    ...skillsOf(run, envs)
  ].join("\n");
}

// scripts/orchestrate/panel-launches.ts
var reportOf = ({ change, round }, suffix) => `${RUNS}/review_${change}_r${round}_${suffix}.md`;
var prefixOf = ({ change }) => change === "none" ? "" : `${change}_`;
function reviewerLaunches(run, panel3, scope) {
  const { round, base, rejected } = panel3;
  const paths = (id) => unique(environment(run, id)?.paths ?? []).join(" ") || ".";
  return scope.reviewers.map((id) => {
    const report = reportOf(panel3, `reviewer_${id}`);
    const diffPaths = () => scope.touched.length === 0 ? "." : paths(id);
    return {
      role: "reviewer",
      name: `${prefixOf(panel3)}r${round}_reviewer_${id}`,
      report,
      text: () => reviewerText(run, { name: "reviewer", report, envs: [id], diffPaths: diffPaths(), base, round, rejected: rejected[report] })
    };
  });
}
function securityLaunch(run, panel3, scope) {
  const { round, base, rejected } = panel3;
  const report = reportOf(panel3, "security");
  const envs = scope.touched.length > 0 ? scope.touched : scope.reviewers;
  return {
    role: "reviewer-security",
    name: `${prefixOf(panel3)}r${round}_security`,
    report,
    text: () => reviewerText(run, { name: "reviewer-security", report, envs, diffPaths: ".", base, round, rejected: rejected[report] })
  };
}
function designText(run, { change, round, rejected }, { env, group, total }, report) {
  return [
    template(run, "design-reviewer", { report, digest: digestOf(run.change, env) }).trimEnd(),
    `Change: ${change}`,
    `Round: ${round}`,
    `Group ${group} of ${total}`,
    "Diff: git status --short",
    ...reviewContext(run),
    ...list("Developer reports (local captures)", devReports(run)),
    `Captures directory: ${run.binding.tests.ui_evidence_dir}`,
    ...resultsBlock(run),
    ...specBlock(run, change),
    ...claimsBlock(run),
    ...rejected[report] ? [`${REJECTED}${rejected[report]}`] : []
  ].join("\n");
}
function designLaunch(run, panel3, group) {
  const source = `design_${group.env}-g${group.group}`;
  const report = reportOf(panel3, source);
  return {
    role: "design-reviewer",
    name: `${prefixOf(panel3)}r${panel3.round}_${source}`,
    report,
    text: () => designText(run, panel3, group, report)
  };
}
function panelLaunches(run, panel3) {
  const scope = panelScope(run, panel3.change, panel3.round, panel3.base);
  return [
    ...reviewerLaunches(run, panel3, scope),
    ...scope.security ? [securityLaunch(run, panel3, scope)] : [],
    ...scope.groups.map((group) => designLaunch(run, panel3, group))
  ];
}

// scripts/orchestrate/panel.ts
function consolidate(run, command, { change, round }) {
  return tool(run, ["./review-consolidate.ts", "./review-consolidate.mjs"], [command, "--change", change, "--round", String(round)]);
}
function checkedReports(run, panel3) {
  const { round, base } = panel3;
  const step = { id: "panel", title: `review round ${round}` };
  for (; ; ) {
    const launches = panelLaunches(run, panel3);
    if (launches.length === 0) throw new Refusal(`round ${round} has no reviewer to launch: the diff from ${base} touches nothing`);
    launchMissing(run, step, launches);
    const checked = consolidate(run, "check", panel3);
    if (checked.status === 0) return checked.stdout;
    const culprit = launches.find((launch) => checked.stderr.includes(launch.report));
    if (culprit === void 0 || panel3.rejected[culprit.report]) throw new Refusal(checked.stderr.trim());
    panel3.rejected[culprit.report] = checked.stderr.trim().replace(/\s*\n\s*/g, " ");
    remove(run, culprit.report);
  }
}
function verifierLaunch(run, { change, round, base }, checked, ids) {
  const report = `${RUNS}/review_${change}_r${round}_verify.md`;
  const listed = checked.split("\n").filter((line) => ids.includes(line.split(" ")[0]));
  const envs = unique(
    roundFindings(run, change, round).filter((item) => ids.includes(item.id)).map((item) => environmentOfFile(run, item.file))
  );
  const holding = holdingEnvironments(run, envs);
  const digests = (holding.length > 0 ? holding : ["none"]).map((id) => digestOf(run.change, id)).join("\nDigest: ");
  return {
    role: "finding-verifier",
    name: `${change === "none" ? "" : `${change}_`}r${round}_verify`,
    report,
    text: () => [
      template(run, "finding-verifier", { report, digest: digests }).trimEnd(),
      ...list("Findings", listed),
      `Diff: git diff ${range(run, base)}`,
      ...reviewContext(run),
      ...listed.some((line) => / Correctness /.test(line)) ? specBlock(run, change) : [],
      ...skillsOf(run, holding)
    ].join("\n")
  };
}
function verifyFindings(run, panel3, checked) {
  const needed = checked.match(/^Needs verification: (.*)$/m)?.[1] ?? "none";
  if (needed === "none") return;
  const launch = verifierLaunch(run, panel3, checked, needed.split(" "));
  launchMissing(run, { id: "verify-findings", title: `verify the findings of round ${panel3.round}` }, [launch]);
}
function panelRound(run, change, round, base) {
  const existing = verdictOf(run, change, round);
  if (existing) return existing;
  const panel3 = { change, round, base, rejected: {} };
  verifyFindings(run, panel3, checkedReports(run, panel3));
  const finalized = consolidate(run, "finalize", panel3);
  if (finalized.status !== 0) throw new Refusal(finalized.stderr.trim());
  return verdictOf(run, change, round);
}

// scripts/orchestrate/red.ts
import { posix as posix10 } from "node:path";
var HARNESS_TESTS = "**/*.test.mjs";
function redArguments(args) {
  const [env, ...rest] = args;
  const paths = { "--contract": [], "--red": [] };
  let current;
  for (const arg of rest) {
    if (Object.hasOwn(paths, arg)) current = paths[arg];
    else if (current === void 0) throw new Refusal(`unknown argument "${arg}"`);
    else current.push(posix10.normalize(arg));
  }
  if (!env || paths["--red"].length === 0) throw new Refusal("red needs <env> --contract <file>\u2026 --red <file>\u2026");
  return { env, contract: paths["--contract"], tests: paths["--red"] };
}
function openEntry(run, plan, env) {
  const entry2 = plan.entries.find((item) => {
    if (!item.envs.some((part) => part.env === env)) return false;
    const suffix = `${plan.entries.length > 1 ? `_${item.id}` : ""}${item.envs.length > 1 ? `_${env}` : ""}`;
    return !hasAcceptedCycle(metrics(run), suffix);
  });
  if (entry2 === void 0) throw new Refusal(`no entry of the plan is open in environment ${env}`);
  if (entry2.envs.find((part) => part.env === env)?.exempt) throw new Refusal(`entry ${entry2.id} is exempt in ${env}: it has no red commit`);
  return entry2;
}
function unitGlobs(run, env) {
  if (env === HARNESS_ENVIRONMENT_ID) return [HARNESS_TESTS];
  const declared = run.binding.environments.find(({ id }) => id === env);
  return (declared && unitTestOf(declared)?.files) ?? [];
}
function checkPaths(run, env, paths, tests) {
  const owner = environment(run, env);
  const outside = paths.filter((path6) => path6.startsWith("..") || !inPaths(owner, path6));
  if (outside.length > 0) throw new Refusal(`outside the paths of ${env}: ${outside.join(", ")}`);
  const globs = unitGlobs(run, env);
  const wrong = tests.filter((path6) => !globs.some((glob) => posix10.matchesGlob(path6, glob)));
  if (wrong.length > 0) throw new Refusal(`${wrong.join(", ")}: no unit test file of the binding (${globs.join(", ")})`);
}
function commitRed(run, { env, contract, tests }) {
  const entry2 = openEntry(run, readPlan(run), env);
  const paths = unique([...contract, ...tests]);
  checkPaths(run, env, paths, tests);
  const lock = lockFile(env);
  return withMutex(run, () => {
    if (has(run, lock)) throw new Refusal(`${lock} already exists: the red commit of this entry is made`);
    const result = commitPaths(run, paths, subject(entry2, "red"), env);
    if (result.error) throw new Refusal(`the red commit was rejected; fix it and call red again:
${result.error}`);
    if (!result.sha) throw new Refusal("nothing to commit: none of the listed paths changed");
    ops(run, "batch:red");
    write(run, lock, tests.map((path6) => `${path6}
`).join(""));
    return `batch red ${result.sha}
locked ${tests.join(", ")} in ${lock}`;
  });
}

// scripts/context/ctx-file.ts
import { closeSync, openSync, readFileSync as readFileSync10 } from "node:fs";
import path5 from "node:path";

// scripts/escape-regexp.ts
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// scripts/context/ctx-consumers.ts
import { spawnSync as spawnSync6 } from "node:child_process";
import { readFileSync as readFileSync9 } from "node:fs";
import path4 from "node:path";

// scripts/diff-size.ts
var COMMAND_MAX_BUFFER = 256 * 1024 * 1024;

// scripts/context/ctx-options.ts
var USAGE2 = "usage: node .agent-factory/bin/ctx.mjs --file <path> [--lines a-b] [--tests] [--consumers] [--conventions <env>] | --diff <base> [--siblings] [--rules]";
var UsageError = class extends Error {
};
var failureText2 = (error) => `ctx: ${error.message}
${error instanceof UsageError ? `${USAGE2}
` : ""}`;

// scripts/context/ctx-text.ts
import { statSync as statSync3 } from "node:fs";
import path2 from "node:path";
var NONE = "none";
var NUL_CHARACTER = "\0";
var orNone = (lines) => lines.length > 0 ? lines : [NONE];
var section = (heading, lines) => ({ heading, lines: orNone(lines) });
var uniqueSorted = (values) => [...new Set(values)].sort();
var withoutExtension = (file) => file.replace(/\.[^./]+$/, "");
var fileStem = (file) => path2.posix.basename(file).split(".")[0];
function isFile(absolutePath) {
  try {
    return statSync3(absolutePath).isFile();
  } catch {
    return false;
  }
}
function nulFields(output) {
  return output.split(NUL_CHARACTER).filter((field) => field !== "");
}
function render(sections) {
  return `${sections.map(({ heading, lines }) => [heading, ...lines].join("\n")).join("\n\n")}
`;
}

// scripts/context/ctx-conventions.ts
function environmentsOf3(root) {
  const binding = loadProjectBinding(root);
  const harness = harnessEnvironmentOf(binding);
  return harness === void 0 ? binding.environments : [...binding.environments, harness];
}

// scripts/context/ctx-git.ts
import { spawnSync as spawnSync5 } from "node:child_process";
function gitGrep(root, args) {
  const result = spawnSync5("git", ["grep", ...args], { cwd: root, encoding: "utf8", maxBuffer: COMMAND_MAX_BUFFER });
  if (result.status === 0) return result.stdout;
  if (result.status === 1) return "";
  throw new Error(`git grep failed: ${(result.stderr ?? "").trim()}`);
}

// scripts/context/ctx-tsconfig.ts
import { readFileSync as readFileSync8 } from "node:fs";
import path3 from "node:path";
var TSCONFIG_FILE = "tsconfig.json";
var REPOSITORY_FOLDER = ".";
var WILDCARD = "*";
var JSON_STRING_PREFIX = '"';
var JSON_STRING_OR_COMMENT = /"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
var JSON_STRING_OR_TRAILING_COMMA = /"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g;
var keepJsonStrings = (token) => token.startsWith(JSON_STRING_PREFIX) ? token : "";
function jsonWithoutCommentsAndTrailingCommas(text) {
  return text.replace(JSON_STRING_OR_COMMENT, keepJsonStrings).replace(JSON_STRING_OR_TRAILING_COMMA, keepJsonStrings);
}
function readTsconfigPaths(root, folder) {
  const tsconfig = path3.join(root, folder, TSCONFIG_FILE);
  if (!isFile(tsconfig)) return null;
  try {
    const options2 = JSON.parse(jsonWithoutCommentsAndTrailingCommas(readFileSync8(tsconfig, "utf8"))).compilerOptions;
    const patterns = options2?.paths;
    if (patterns === null || typeof patterns !== "object") return null;
    return { base: path3.posix.join(folder, typeof options2.baseUrl === "string" ? options2.baseUrl : REPOSITORY_FOLDER), patterns };
  } catch {
    return null;
  }
}
function cachedTsconfigPaths(root, cache, folder) {
  if (!cache.has(folder)) cache.set(folder, readTsconfigPaths(root, folder));
  return cache.get(folder);
}
function folderAndAncestors(folder) {
  return folder === REPOSITORY_FOLDER ? [folder] : [folder, ...folderAndAncestors(path3.posix.dirname(folder))];
}
function nearestTsconfigPaths(root, cache, importer) {
  const folder = folderAndAncestors(path3.posix.dirname(importer)).find((candidate) => cachedTsconfigPaths(root, cache, candidate) !== null);
  return folder === void 0 ? null : cache.get(folder) ?? null;
}
function wildcardCapture(pattern, specifier) {
  const [prefix = "", suffix] = pattern.split(WILDCARD);
  if (suffix === void 0) return specifier === pattern ? "" : null;
  const fits = specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length;
  return fits ? specifier.slice(prefix.length, specifier.length - suffix.length) : null;
}
function tsconfigPathsTargets(tsconfigPaths, specifier) {
  const matching = Object.entries(tsconfigPaths.patterns).find(
    ([pattern2, targets2]) => Array.isArray(targets2) && wildcardCapture(pattern2, specifier) !== null
  );
  if (matching === void 0) return null;
  const [pattern, targets] = matching;
  const captured = wildcardCapture(pattern, specifier);
  return targets.filter((target) => typeof target === "string").map((target) => path3.posix.join(tsconfigPaths.base, target.replace(WILDCARD, captured)));
}

// scripts/context/ctx-consumers.ts
var GRAPH_BINARY_VARIABLE = "HARNESS_GRAPHIFY_BIN";
var DEFAULT_GRAPH_BINARY = "graphify";
var GRAPH_TIMEOUT_MS = 12e4;
var GRAPH_FALLBACK_LINE = "graph unavailable \u2014 git grep fallback";
var GRAPH_TRUNCATED_LINE = "graph truncated \u2014 completed by git grep";
var GRAPH_NODE_HEADER = /^Node:/m;
var GRAPH_TRUNCATION = /^\s*\.\.\. and \d+ more\s*$/m;
var GRAPH_INCOMING_EDGE = /^\s*<--\s.*\[[^\]]+\]\s+\[[A-Z]+\]\s+(\S+):L\d+\s*$/;
var IMPORT_SPECIFIER = /(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g;
var CODE_EXTENSION = /\.[cm]?[jt]sx?$/;
var RELATIVE_SPECIFIER = ".";
var BARE_ALIAS = "@";
var SOURCE_ALIAS = "@/";
var SOURCE_FOLDER = "src";
function graphNodeId(file) {
  return withoutExtension(file).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function graphBinary() {
  const configured2 = process.env[GRAPH_BINARY_VARIABLE];
  return isNonEmptyString(configured2) ? configured2 : DEFAULT_GRAPH_BINARY;
}
function graphAnswer(root, file) {
  const result = spawnSync6(graphBinary(), ["explain", graphNodeId(file)], {
    cwd: root,
    encoding: "utf8",
    timeout: GRAPH_TIMEOUT_MS,
    maxBuffer: COMMAND_MAX_BUFFER
  });
  if (result.error !== void 0 || result.status !== 0 || !GRAPH_NODE_HEADER.test(result.stdout)) return null;
  const consumers = result.stdout.split("\n").map((line) => GRAPH_INCOMING_EDGE.exec(line)?.[1]).filter((consumer) => consumer !== void 0 && consumer !== file);
  return { consumers: uniqueSorted(consumers), truncated: GRAPH_TRUNCATION.test(result.stdout) };
}
function isSpecifierOf(resolved, file) {
  if (resolved === file) return true;
  return CODE_EXTENSION.test(file) && resolved.replace(CODE_EXTENSION, "") === withoutExtension(file);
}
function sourceFolderOf(workspaces, importer) {
  const workspace = workspaces.filter((prefix) => importer.startsWith(prefix)).sort((left, right) => right.length - left.length)[0];
  return workspace === void 0 ? null : path4.posix.join(workspace, SOURCE_FOLDER);
}
function packageSpecifierResolvesTo(specifier, file) {
  const segments2 = specifier.split("/");
  const scoped = segments2[0].startsWith(BARE_ALIAS);
  const name = segments2[scoped ? 1 : 0];
  const inside = segments2.slice(scoped ? 2 : 1).join("/");
  if (name === void 0 || inside === "") return false;
  const folders = file.split("/");
  const packageFolder = folders.indexOf(name);
  if (packageFolder === -1) return false;
  return folders.slice(packageFolder + 1).some((_, start) => isSpecifierOf(inside, folders.slice(packageFolder + 1 + start).join("/")));
}
function resolvesTo(resolution, { importer, specifier, file }) {
  if (specifier.startsWith(RELATIVE_SPECIFIER)) return isSpecifierOf(path4.posix.join(path4.posix.dirname(importer), specifier), file);
  const tsconfigPaths = nearestTsconfigPaths(resolution.root, resolution.tsconfigs, importer);
  const targets = tsconfigPaths === null ? null : tsconfigPathsTargets(tsconfigPaths, specifier);
  if (targets !== null) return targets.some((target) => isSpecifierOf(target, file));
  if (specifier.startsWith(SOURCE_ALIAS)) {
    const sourceFolder = sourceFolderOf(resolution.workspaces, importer);
    return sourceFolder !== null && isSpecifierOf(path4.posix.join(sourceFolder, specifier.slice(SOURCE_ALIAS.length)), file);
  }
  return packageSpecifierResolvesTo(specifier, file);
}
function importsFile(resolution, importer, file) {
  const absolute = path4.join(resolution.root, importer);
  if (!isFile(absolute)) return false;
  const specifiers = [...readFileSync9(absolute, "utf8").matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);
  return specifiers.some((specifier) => resolvesTo(resolution, { importer, specifier, file }));
}
function importingFiles(root, file) {
  const stem = escapeRegExp(fileStem(file));
  const importPattern = `(from|import|require)[[:space:]]*\\(?[[:space:]]*['"]([^'"]*/)?${stem}(\\.[a-z]+)?['"]`;
  const candidates = nulFields(gitGrep(root, ["-l", "-z", "-E", "--untracked", "-e", importPattern]));
  const resolution = { root, workspaces: environmentsOf3(root).flatMap(({ paths }) => paths), tsconfigs: /* @__PURE__ */ new Map() };
  return uniqueSorted(candidates.filter((candidate) => candidate !== file && importsFile(resolution, candidate, file)));
}
function consumerLines(root, file) {
  const answer = graphAnswer(root, file);
  if (answer === null) return [GRAPH_FALLBACK_LINE, ...orNone(importingFiles(root, file))];
  if (!answer.truncated) return answer.consumers;
  return [GRAPH_TRUNCATED_LINE, ...uniqueSorted([...answer.consumers, ...importingFiles(root, file)])];
}

// scripts/context/ctx-file.ts
function repositoryFile(root, file, base) {
  const absolute = path5.resolve(base, file);
  const relative2 = path5.relative(root, absolute);
  if (relative2.startsWith("..") || path5.isAbsolute(relative2)) throw new UsageError(`${file} is outside the repository`);
  if (!isFile(absolute)) throw new UsageError(`${file} is not a file`);
  return relative2.split(path5.sep).join("/");
}
function consumersSection(root, file) {
  const target = repositoryFile(root, file, root);
  closeSync(openSync(path5.join(root, target), "r"));
  return section("## consumers", consumerLines(root, target));
}

// scripts/refs/text.ts
var oneLine = (text) => text.trim().replace(/\s*[\r\n]+\s*/g, " ");

// scripts/orchestrate/blast.ts
var BLAST_HEADING = "## Location knowledge (step 7.8)";
var UNASKED = "blast_unasked";
var SIGNATURE = /^([+-])\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)/;
var NO_REFERENCES = { text: "", files: [] };
function consumersOf(run, file) {
  if (!has(run, file)) return { file, text: `${file}: deleted`, failed: false, files: [] };
  try {
    const consumers = render([consumersSection(run.cwd, file)]).trimEnd();
    return { file, text: `## file ${file}
${consumers}`, failed: false, files: consumers.split("\n").slice(1) };
  } catch (error) {
    return { file, text: `${file}: ctx failed: ${failureText2(error).trim()}`, failed: true, files: [] };
  }
}
function withoutGenerated(run, files) {
  const fields = gitOut(run, "check-attr", "-z", "linguist-generated", "--", ...files).split("\0");
  const generated = new Set(fields.filter((_, index) => index % 3 === 0 && ["set", "true"].includes(fields[index + 2])));
  return files.filter((file) => !generated.has(file));
}
function referencesSince(run, base) {
  if (run.binding.lsp === void 0) return NO_REFERENCES;
  const result = tool(run, ["./refs.mjs", "./refs.ts"], ["--changed", base, "--json"]);
  if (result.status === 0) return JSON.parse(result.stdout);
  return { text: `LSP unavailable: ${oneLine(result.stderr.replace(/^refs: /, ""))}`, files: [] };
}
var usersOf = (consumers, references) => unique([...consumers.flatMap((consumer) => consumer.files), ...references.files]);
function writeConsumerTests(run, users) {
  if (has(run, BLAST_TESTS)) return;
  const tests = users.filter((file) => envOfTest(run, file) !== void 0 && has(run, file));
  write(run, BLAST_TESTS, tests.map((file) => `${file}
`).join(""));
}
function appendConsumers(run, digests, consumers, references) {
  if (digests.length === 0) return;
  const body = [
    BLAST_HEADING,
    "Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.",
    ...consumers.length === 0 ? ["N/A \u2014 the block changes no code"] : consumers.map((consumer) => consumer.text),
    ...references.text === "" ? [] : [references.text]
  ].join("\n");
  for (const digest of digests) append(run, digest, `
${body}
`);
}
function removesCode(run, base, changed) {
  const deleted = outsideRuns(gitOut(run, "diff", "--name-only", "--no-renames", "--diff-filter=D", base).split("\n"));
  if (deleted.length > 0 && withoutGenerated(run, deleted).length > 0) return true;
  const signatures = gitOut(run, "diff", base, "--", ...changed).split("\n").flatMap((line) => {
    const match = line.match(SIGNATURE);
    return match === null ? [] : [match];
  });
  const added = new Set(signatures.filter((match) => match[1] === "+").map((match) => match[2]));
  return signatures.some((match) => match[1] === "-" && !added.has(match[2]));
}
function isOutsideUse(run, file) {
  return has(run, file) && environmentOfFile(run, file) !== void 0 && envOfTest(run, file) === void 0 && !isKindFile(run, file);
}
function needsAnswer(run, base, changedFiles, { consumers, users }) {
  const changed = consumers.map((consumer) => consumer.file);
  if (!changed.some((file) => environmentOfFile(run, file) !== void 0)) return false;
  if (run.binding.graph !== void 0 || consumers.some((consumer) => consumer.failed)) return true;
  const outside = users.filter((file) => !changedFiles.includes(file));
  return outside.some((file) => isOutsideUse(run, file)) || removesCode(run, base, changed);
}
function blastRadius(run) {
  const digests = runFiles(run, /^digest_none_[a-z0-9-]+\.md$/).filter((digest) => !read(run, digest).includes(BLAST_HEADING));
  const undecided = !accepted(run, UNASKED) && !has(run, answerFile("blast")) && !inReview(run);
  if (digests.length === 0 && !undecided) return;
  const base = blockStart(run);
  const changedFiles = changedSince(run, base);
  const consumers = withoutGenerated(run, changedFiles).map((file) => consumersOf(run, file));
  const references = referencesSince(run, base);
  const users = usersOf(consumers, references);
  writeConsumerTests(run, users);
  appendConsumers(run, digests, consumers, references);
  if (!undecided) return;
  if (!needsAnswer(run, base, changedFiles, { consumers, users })) return accept(run, UNASKED);
  halt(run, {
    id: "blast-radius",
    title: `complete the blast radius in every digest, then write ${answerFile("blast")} with its ## Tests section`,
    fragments: ["blast-radius"]
  });
}

// scripts/orchestrate/cycle.ts
var intentPath = ({ issue, suffix }, index) => `${RUNS}/intent_none${issue}_batch${index + 1}${suffix}.md`;
function greenBatches(cycle) {
  return (cycle.env.green ?? []).map((batch, index) => {
    const intent = batch.risk === "high" ? `; intent path ${intentPath(cycle, index)}` : "";
    return `step ${index + 1} (risk: ${batch.risk}${intent}): ${batch.tasks.join(" \xB7 ")}`;
  });
}
function redTasks(env) {
  if (env.exempt) return [];
  return env.red?.length ? env.red : ["no red task named"];
}
function closeTasks(env, needsClose2) {
  if (!needsClose2) return [];
  return env.close?.length ? env.close : ["no close task named"];
}
function needsClose({ run, env }) {
  return (env.close ?? []).length > 0 || testKinds(run.binding).some((kind) => kind.environment === env.env);
}
function startOf({ run, env }, { previous, owed }) {
  const done = previous.flatMap((path6) => [...read(run, path6).matchAll(/^- (?:green )?step (\d+)\b/gim)].map((match) => Number(match[1])));
  const step = Math.max(0, ...done) + 1;
  const redDone = has(run, lockFile(env.env));
  let start = "contract";
  if (env.exempt || redDone) start = step > (env.green ?? []).length ? "close" : `green step ${step}`;
  if (owed.length > 0) start = "close";
  return { start, redDone };
}
function cycleText(cycle, input) {
  const { run, entry: entry2, env } = cycle;
  const { report, previous, answers, owed } = input;
  const { start, redDone } = startOf(cycle, input);
  const closing = needsClose(cycle);
  if (!closing && owed.length === 0) register(run, "decision", `Close skipped in ${env.env}: nothing to close`);
  const ui = (env.ui || environment(run, env.env)?.ui) && designReference(run, env.env);
  return [
    template(run, "cycle", { report, digest: digestOf(run.change, env.env), start }).trimEnd(),
    `Task: ${entry2.id} \u2014 ${entry2.title ?? entry2.summary}; none \u2014 issue ${entry2.id}, the tasks come from the issue description`,
    `Environment: ${env.env}`,
    env.exempt ? "Exempt entry: no contract, no red tests, no `red` op." : `Red op: ${ENGINE} red ${env.env} --contract <file>\u2026 --red <file>\u2026`,
    ...list("Red tasks", redTasks(env)),
    ...list("Green batches, in order", greenBatches(cycle)),
    ...list("Close tasks", closeTasks(env, closing)),
    ...ui ? ["UI batch"] : [],
    ...list("Handover reports", redDone || answers.length + owed.length > 0 ? previous.filter((path6) => has(run, path6)) : []),
    ...owedList(owed),
    ...list("Reports of earlier entries (read their ### New symbols rows)", run.reports),
    ...list("Decisions of the orchestrator", answers),
    ...pointers([env])
  ].join("\n");
}
function cycleSlot(run, entry2, env) {
  const issue = requiredPlan(run).entries.length > 1 ? `_${entry2.id}` : "";
  const suffix = entry2.envs.length > 1 ? `_${env.env}` : "";
  const cycle = { run, entry: entry2, env, issue, suffix };
  const intents = (env.green ?? []).flatMap((batch, index) => batch.risk === "high" ? [intentPath(cycle, index)] : []);
  const stem = `${issue ? `${entry2.id}_` : ""}cycle${suffix}`;
  const text = (input) => cycleText(cycle, input);
  return { name: `cycle${issue}${suffix}`, stem, env: env.env, intents, text, entry: entry2, plan: env };
}
function implementEntry(run, entry2, index) {
  const slots = entry2.envs.map((env) => cycleSlot(run, entry2, env));
  const starting = slots.every((slot) => attempts(run, slot.name) === 0);
  if (index === 0 && starting) {
    once(run, /^plan end /m, "plan:end");
    once(run, /^implement start /m, "implement:start");
  }
  const step = {
    id: "implement",
    title: `cycle of ${entry2.id} (${entry2.envs.map((env) => env.env).join(", ")})`,
    fragments: requiredPlan(run).entries.length > 1 && starting ? ["epic"] : []
  };
  developers(run, step, slots, (result) => {
    const batch = result.slot.plan?.exempt === true ? "contract" : "green";
    return acceptDeveloper(run, result, { entry: entry2, batch, phase: batch });
  });
}
function implement(run) {
  for (const [index, entry2] of requiredPlan(run).entries.entries()) implementEntry(run, entry2, index);
  once(run, /^implement end /m, "implement:end", "verify:start");
}

// scripts/orchestrate/protected-tests.ts
function lockProtectedTests(run) {
  const files = unique(requiredPlan(run).entries.flatMap((entry2) => entry2.envs.flatMap((env) => env.protectedTests ?? [])));
  if (files.length === 0) return remove(run, PROTECTED_LOCK);
  write(run, PROTECTED_LOCK, files.map((file) => `${file}
`).join(""));
}

// scripts/orchestrate/ready.ts
var MARK = "ready";
var LOG = `${RUNS}/ready.log`;
function readyCommands(run) {
  const planned = new Set(requiredPlan(run).entries.flatMap((entry2) => entry2.envs.map((env) => env.env)));
  const kinds = testKinds(run.binding).filter((kind) => planned.has(kind.environment));
  return unique(kinds.flatMap((kind) => kind.ready ?? []));
}
function stopNotReady(run, command) {
  recordEnd(run, "early");
  return halt(run, {
    id: MARK,
    title: "stopped: a ready command failed before any code was written",
    notes: [`ready failed: ${failureText(run, command, LOG)}`, "Fix it, then run `next` again."],
    last: true
  });
}
function forgetEarlyEnd(run) {
  const lines = metrics(run).split("\n");
  const kept = lines.filter((line) => line !== endLine("early"));
  if (kept.length < lines.length) write(run, METRICS, kept.join("\n"));
}
function proveReady(run) {
  if (accepted(run, MARK) || /^implement start /m.test(metrics(run))) return;
  const commands = readyCommands(run);
  const failed = commands.find((command) => !runLogged(run, command, LOG));
  if (failed !== void 0) stopNotReady(run, failed);
  forgetEarlyEnd(run);
  if (commands.length > 0) accept(run, MARK);
}

// scripts/orchestrate/review.ts
function stalled(run, round) {
  const critical = (number) => Number(metrics(run).match(new RegExp(`^round ${number} findings critical=(\\d+)`, "m"))?.[1] ?? 0);
  let count = 0;
  for (let number = 2; number <= round; number += 1) {
    if (verdictOf(run, "none", number) === "APPROVED" || critical(number) < critical(number - 1)) count = 0;
    else count += 1;
    if (count >= 2 && number < round && has(run, fixList(`r${number}`))) count = 0;
  }
  return count >= 2;
}
var approvedEnd = (run) => openDoubts(metrics(run)).length > 0 ? "needs-decision" : "approved";
function stopWhenStalled(run, { round, verdict, findings, listPath }) {
  if (verdict !== "CHANGES_REQUESTED" || has(run, listPath) || round <= 1 || !stalled(run, round)) return;
  for (const item of findings) register(run, "decision", `Not fixed (stalled): ${item.file}:${item.line} \u2014 ${item.claim}`);
  throw new Stop("no converge: two re-reviews did not lower the open CRITICALs", "stalled");
}
function requireFixList(run, { round, findings, listPath }) {
  const written = has(run, listPath);
  const accounted = accountedIds(run, listPath);
  const missing = findings.map((item) => item.id).filter((id) => !accounted.includes(id));
  if (written && missing.length === 0) return;
  halt(run, {
    id: "decide-findings",
    title: `classify every finding of round ${round} and write ${listPath}, one line per finding: \`- F<n> <note>\` or \`Out: F<n> <f<n>|q<n>|issue <id>>\``,
    fragments: ["decide-findings"],
    notes: [...describeVerdict(run, "none", round), ...written ? [`Not accounted for: ${missing.join(", ")}`] : []]
  });
}
function nothingToFix(waits, verdict) {
  if (waits) return { end: "needs-decision" };
  if (verdict === "APPROVED") return { end: "approved" };
  throw new Stop("empty fix list: every finding of a CHANGES_REQUESTED round is out of hand", "early");
}
function fixed(run, fix) {
  const done = fixRound(run, fix);
  finalRunOfRound(run, fix);
  return done.snapshot;
}
function applyFixes(run, reviewed) {
  const { round, verdict, findings, listPath } = reviewed;
  const ids = fixListIds(run, listPath);
  const criticalFixed = findings.some((item) => item.severity === "CRITICAL" && ids.includes(item.id));
  const waits = openDoubts(metrics(run)).length > 0 && !criticalFixed;
  const answered = fixList(`r${round}b`);
  if (ids.length === 0 && !has(run, answered)) return nothingToFix(waits, verdict);
  const number = fixNumber(run, "fix", round);
  const fix = { label: `fix${round}`, batch: `fix ${number}`, source: `${RUNS}/review_none.md`, listPath, findings };
  const snapshot = ids.length > 0 ? fixed(run, fix) : null;
  if (has(run, answered)) {
    const again = fixed(run, { ...fix, label: `fix${round}b`, batch: `fix ${number}b`, listPath: answered });
    return { snapshot: snapshot ?? again };
  }
  if (verdict === "APPROVED") return { end: approvedEnd(run) };
  if (waits) return { end: "needs-decision" };
  return { snapshot };
}
function reviewRound(run, state) {
  const { round } = state;
  once(run, /^review start /m, "verify:end", "review:start");
  if (!verdictOf(run, "none", round))
    once(run, new RegExp(`^round ${round} \\w+ start `, "m"), `round:${round}:${round === 1 ? "first" : "fix"}:start`);
  const verdict = panelRound(run, "none", round, state.base);
  const findings = roundFindings(run, "none", round);
  const reviewed = { round, verdict, findings, listPath: fixList(`r${round}`) };
  if (verdict === "APPROVED" && findings.length === 0) return { end: approvedEnd(run) };
  stopWhenStalled(run, reviewed);
  requireFixList(run, reviewed);
  return applyFixes(run, reviewed);
}
function reviewRounds(run, state) {
  for (; ; ) {
    const step = reviewRound(run, state);
    if ("end" in step) return step.end;
    state.base = step.snapshot;
    state.round += 1;
  }
}

// scripts/orchestrate/walk.ts
function createRun({ cwd, now, entryUrl }, { modes, noPr = false, change = "none" }) {
  return {
    cwd,
    now,
    entryUrl,
    modes,
    noPr,
    change,
    binding: loadProjectBinding(cwd),
    plan: null,
    files: [],
    reports: [],
    pushes: [],
    afterPanel: [],
    afterApproval: false,
    verifyRuns: 0,
    takenVerifications: /* @__PURE__ */ new Set(),
    round: 1
  };
}
function stopBeforeImplementing(run) {
  if (!has(run, SUMMARY)) halt(run, { id: "plan", title: `plan the issue and write ${PLAN}`, fragments: ["plan"] });
  terminal(run, { stop: "stopped before implementing", end: "early", delivery: 1 });
  return block(run, { id: "done", title: `print ${RESULT}`, last: true });
}
function loadRunPlan(run) {
  if (!has(run, METRICS)) throw new Refusal(`${METRICS} is missing: run node .agent-factory/bin/run-state.mjs init first`);
  const wrongBranch = checkRun(metrics(run), currentBranchName(run) || null);
  if (wrongBranch) throw new Refusal(`${wrongBranch}: run node .agent-factory/bin/run-state.mjs init first`);
  const plan = readPlan(run);
  run.plan = plan;
  const issue = metrics(run).match(/^issue (\S+)/m)?.[1];
  if (issue && plan.issue && issue !== plan.issue)
    throw new Refusal(`${PLAN} plans ${plan.issue} but the run record names ${issue}: write the plan of this run`);
}
function reviewIfDue(run, state) {
  if (!state.review) return;
  run.round = state.round;
  state.end = reviewRounds(run, state);
  run.round = state.round;
  state.review = false;
  state.stop = state.end === "needs-decision" ? "falta una decisi\xF3n" : null;
}
function advance(run, state) {
  implement(run);
  blastRadius(run);
  verifyWithRetry(run, verificationEnvironments(run, []));
  state.base = blockStart(run);
  for (; ; ) {
    reviewIfDue(run, state);
    terminal(run, { stop: state.stop, end: state.end, delivery: state.delivery });
    if (run.noPr) return block(run, { id: "done", title: `present ${RESULT}`, fragments: ["summary"], last: true });
    deliver(run, state);
  }
}
function walk(run) {
  if (!has(run, PLAN)) return stopBeforeImplementing(run);
  loadRunPlan(run);
  proveReady(run);
  lockProtectedTests(run);
  const state = { round: 1, base: "", delivery: 1, review: true, end: null, stop: null };
  try {
    return advance(run, state);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    run.round = state.round;
    recordFailure(run, error);
    return deliverStopped(run, state, error);
  }
}

// scripts/orchestrate/commands.ts
function options(args, allowed) {
  const values = {};
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (!Object.hasOwn(allowed, name)) throw new Refusal(`unknown argument "${name}"`);
    if (allowed[name] === "flag") values[name.slice(2)] = true;
    else {
      if (args[index + 1] === void 0) throw new Refusal(`${name} needs a value`);
      values[name.slice(2)] = args[index + 1];
      index += 1;
    }
  }
  return values;
}
var next = (args, context) => {
  const values = options(args, { "--modes": "value", "--no-pr": "flag" });
  if (values.modes === void 0) throw new Refusal("next needs --modes <dir>");
  const run = createRun(context, { modes: values.modes, noPr: values["no-pr"] === true });
  try {
    return walk(run);
  } catch (error) {
    if (error instanceof Halt) return error.block;
    if (error instanceof Stop) return block(run, { id: "stopped", title: error.reason, fragments: ["summary"] });
    throw error;
  }
};
function panelOptions(args) {
  const values = options(args, { "--change": "value", "--round": "value", "--base": "value", "--head": "value", "--modes": "value" });
  const { change, round, base, head, modes } = values;
  if (!change || !/^[1-9]\d*$/.test(round ?? "") || !base || !modes)
    throw new Refusal("panel needs --change <c> --round <N> --base <sha> --modes <dir>");
  return { change, round: Number(round), base, head, modes };
}
var panel = (args, context) => {
  const { change, round, base, head, modes } = panelOptions(args);
  const run = createRun(context, { modes, change });
  run.head = head;
  run.follow = `Then: ${ENGINE} panel --change ${change} --round ${round} --base ${base}${head ? ` --head ${head}` : ""} --modes ${modes}`;
  if (change !== "none") run.recordFile = `${RUNS}/review_${change}_r${round}_launches.md`;
  else if (has(run, PLAN)) run.plan = readPlan(run);
  try {
    panelRound(run, change, round, base);
    return block(run, { id: "verdict", title: `round ${round} is consolidated`, notes: describeVerdict(run, change, round), last: true });
  } catch (error) {
    if (error instanceof Halt) return error.block;
    if (!(error instanceof Stop)) throw error;
    recordFailure(run, error);
    return block(run, { id: "stopped", title: error.reason, last: true });
  }
};
var red = (args, context) => {
  const parsed = redArguments(args);
  return commitRed(createRun(context, { modes: "" }), parsed);
};
var unstack = (args, context) => {
  const values = options(args, { "--blocker": "value", "--merged": "value", "--modes": "value" });
  const { blocker, merged, modes } = values;
  if (!blocker || !merged || !modes) throw new Refusal("unstack needs --blocker <sha> --merged <sha> --modes <dir>");
  const run = createRun(context, { modes });
  run.follow = `Then: ${ENGINE} unstack --blocker ${blocker} --merged ${merged} --modes ${modes}`;
  try {
    const base = unstackBranch(run, blocker, merged);
    return block(run, { id: "unstacked", title: `the branch holds only its own changes over ${base}`, last: true });
  } catch (error) {
    if (error instanceof Halt) return error.block;
    throw error;
  }
};
var COMMANDS2 = { next, red, panel, unstack };
function main2(argv, context) {
  const [command, ...args] = argv;
  try {
    if (!Object.hasOwn(COMMANDS2, command ?? "")) throw new Refusal(`unknown command "${command ?? ""}": next, red, panel or unstack`);
    return { code: 0, stdout: `${COMMANDS2[command](args, context)}
`, stderr: "" };
  } catch (error) {
    return { code: 1, stdout: "", stderr: `orchestrate: ${error.message}
` };
  }
}

// scripts/orchestrate.ts
var located = ({ cwd, now }) => ({ cwd, now, entryUrl: import.meta.url });
var next2 = (args, context) => next(args, located(context));
var panel2 = (args, context) => panel(args, located(context));
var red2 = (args, context) => red(args, located(context));
var main3 = (argv, context) => main2(argv, located(context));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, stdout, stderr } = main3(process.argv.slice(2), { cwd: repositoryRoot(process.cwd()), now: () => /* @__PURE__ */ new Date() });
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = code;
}
export {
  main3 as main,
  next2 as next,
  panel2 as panel,
  red2 as red
};
