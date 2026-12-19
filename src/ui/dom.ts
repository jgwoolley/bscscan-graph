// Small DOM helpers. All data from the CSVs goes through textContent, never innerHTML.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** `el('button.primary#go', {type: 'button', onclick}, 'Go')` */
export function el<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}` | `${K}#${string}`, attrs?: Attrs | Child, ...children: Child[]): HTMLElementTagNameMap[K] {
    const [tag, ...parts] = spec.split(/(?=[.#])/);
    const element = document.createElement(tag as K);
    for (const part of parts) {
        if (part.startsWith('#')) {
            element.id = part.slice(1);
        } else {
            element.classList.add(part.slice(1));
        }
    }
    if (attrs !== null && typeof attrs === 'object' && !(attrs instanceof Node)) {
        for (const [name, value] of Object.entries(attrs)) {
            if (value === undefined || value === false) {
                continue;
            }
            if (typeof value === 'function') {
                element.addEventListener(name.replace(/^on/, ''), value);
            } else if (name === 'className') {
                element.classList.add(...String(value).split(' ').filter(Boolean));
            } else if (value === true) {
                element.setAttribute(name, '');
            } else {
                element.setAttribute(name, String(value));
            }
        }
    } else {
        children.unshift(attrs as Child);
    }
    append(element, ...children);
    return element;
}

export function append(parent: Node, ...children: Child[]) {
    for (const child of children) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return parent;
}

/** Replaces the element's children. */
export function render(parent: Element, ...children: Child[]) {
    parent.replaceChildren();
    append(parent, ...children);
    return parent;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: (SVGElement | string)[]): SVGElementTagNameMap[K] {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) {
        element.setAttribute(name, String(value));
    }
    for (const child of children) {
        element.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return element;
}

export function getElement<T extends HTMLElement>(selector: string) {
    const element = document.querySelector<T>(selector);
    if (!element) {
        throw new Error(`Missing element: ${selector}`);
    }
    return element;
}

/** Runs `fn` after `ms` of quiet; repeated calls restart the timer. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return (...args: A) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
    };
}

/** An external link that never leaks the referrer. */
export function link(href: string, ...children: Child[]) {
    return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, ...children);
}

export function button(label: string, onclick: () => void, className = '') {
    return el('button', { type: 'button', className: className || undefined, onclick }, label);
}
