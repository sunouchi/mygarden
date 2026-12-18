// ノートの画面: 題名、メタ情報、本文（エディタ）、関連ノート。

import { h, add, clear, toast, openPop, isComposingKey } from './dom.js'
import { createEditor } from '../editor/editor.js'
import { asList, asBool, readProps } from '../core/frontmatter.js'
import { slugFromTitle, titleKey, formatDateTime } from '../core/text.js'

const KNOWN = new Set(['publish', 'status', 'type', 'tags', 'name', 'created_at', 'updated_at', 'public_images'])

export class NoteView {
  constructor(app, mount) {
    this.app = app
    this.mount = mount
    this.relatedTimer = 0
    const c = app.current

    this.title = h('textarea.title', {
      rows: 1,
      placeholder: '題名',
      'aria-label': '題名',
      spellcheck: 'false',
      oninput: () => this.fitTitle(),
      onkeydown: (e) => {
        if (e.key === 'Enter' && !isComposingKey(e)) {
          e.preventDefault()
          this.editor.focusStart()
        } else if (e.key === 'Escape') {
          this.title.value = app.current.title
          this.fitTitle()
          this.editor.focus()
        }
      },
      onblur: () => this.commitTitle(),
    })
    this.banner = h('div')
    this.meta = h('div')
    this.editorBox = h('div.editor')
    this.related = h('div.related.inset')
    this.paper = h('article.paper', null, h('div.inset', null, this.title, this.banner, this.meta), this.editorBox, this.related)
    add(clear(mount), h('div.notewrap', null, this.paper))

    this.editor = createEditor({
      parent: this.editorBox,
      doc: c.body,
      ctx: {
        onChange: (text) => {
          const cur = app.current
          if (!cur) return
          cur.body = text
          app.markDirty()
        },
        onOpenLink: (title) => app.openTitle(title),
        onOpenURL: (href, ev) => app.openURL(href, ev),
        onOpenTag: (tag) => app.openTag(tag),
        linkExists: (title) => app.garden.exists(title),
        linkCandidates: () => {
          const me = titleKey(app.current ? app.current.title : '')
          return app.garden.linkCandidates().filter((x) => titleKey(x.title) !== me)
        },
        imageInfo: (src) => app.imageInfo(src),
        onTogglePublic: (src) => app.togglePublicImage(src),
        onImageFiles: (files) => app.saveImages(files),
      },
    })
    // 本文の下の余白を押したら、最後の行へ
    this.paper.addEventListener('mousedown', (e) => {
      if (e.target === this.paper || e.target === this.editorBox) {
        e.preventDefault()
        this.editor.focusEnd()
      }
    })
    this.renderHead()
    this.renderRelated()
  }

  destroy() {
    clearTimeout(this.relatedTimer)
    this.editor.destroy()
  }

  isComposing() {
    return this.editor.isComposing()
  }

  focusBody() {
    this.editor.focus()
  }

  focusTitle() {
    this.title.focus()
    this.title.select()
  }

  fitTitle() {
    this.title.value = this.title.value.replace(/\n/g, '')
    this.title.style.height = 'auto'
    this.title.style.height = this.title.scrollHeight + 'px'
  }

  async commitTitle() {
    const c = this.app.current
    if (!c || this.title.value.trim() === c.title) return
    const ok = await this.app.renameCurrent(this.title.value)
    if (!ok && this.app.current === c) {
      this.title.value = c.title
      this.fitTitle()
    } else if (this.app.current === c) {
      this.title.value = c.title
      this.fitTitle()
      this.renderHead()
    }
  }

  /** ディスクの内容で、画面を作り直す */
  reload() {
    const c = this.app.current
    this.editor.setDoc(c.body)
    this.hideConflict()
    this.renderHead()
    this.renderRelated()
    this.editor.refresh()
  }

  /** メタ情報が変わったあと（公開の印、ピン留め、写真の公開など） */
  metaChanged() {
    this.renderMeta()
    this.editor.refresh()
  }

  /** 保存のあと: 関連ノートを作り直す。ノートが増えた・減ったなら、リンクの色も直す */
  afterSave(setChanged) {
    clearTimeout(this.relatedTimer)
    this.relatedTimer = setTimeout(() => this.renderRelated(), 150)
    if (setChanged) this.editor.refresh()
    if (document.activeElement && this.meta.contains(document.activeElement)) return
    this.renderMeta()
  }

  showConflict() {
    add(clear(this.banner), 
      h(
        'div.banner',
        { role: 'alert' },
        h('span.grow', null, 'このノートは、ほかの場所（別のアプリや端末）で書き換えられました。ここで書いた分は、まだ保存していません。'),
        h('button.btn.small', { onclick: () => this.app.reloadCurrentFromDisk() }, 'ほかで書いた内容を読み込む'),
        h('button.btn.small', { onclick: () => this.app.overwriteDisk() }, 'ここで書いた内容で上書きする'),
      ),
    )
  }

  hideConflict() {
    clear(this.banner)
  }

  renderHead() {
    const c = this.app.current
    this.title.value = c.title
    requestAnimationFrame(() => this.fitTitle())
    if (c.conflict) this.showConflict()
    this.renderMeta()
  }

  renderMeta() {
    const app = this.app
    const c = app.current
    if (!c) return
    const { props, error } = readProps(c.yamlText)
    const box = clear(this.meta)
    if (error) {
      add(box, 
        h('div.subrow', null, h('span.propserror', null, 'メタ情報を読めない（YAML の書き方が壊れている）。'), h('button.linkbtn', { onclick: () => this.editYaml() }, 'テキストで直す')),
      )
      return
    }
    const set = (changes) => {
      if (app.setProps(changes)) this.renderMeta()
    }
    const text = (key, { mono = false, placeholder = '', list = null } = {}) => {
      const input = h('input' + (mono ? '.mono' : ''), {
        type: 'text',
        value: props[key] == null ? '' : String(props[key]),
        placeholder,
        'aria-label': key,
        list: list ? 'dl-' + key : null,
        spellcheck: 'false',
        onkeydown: (e) => {
          if (e.key === 'Enter' && !isComposingKey(e)) input.blur()
        },
        onchange: () => {
          const v = input.value.trim()
          const before = props[key] == null ? '' : String(props[key])
          if (v !== before) set({ [key]: v === '' ? (key in props ? null : undefined) : v })
        },
      })
      return list ? [input, h('datalist', { id: 'dl-' + key }, list.map((v) => h('option', { value: v })))] : input
    }
    const publish = asBool(props.publish)
    const tags = asList(props.tags)
    const tagInput = h('input', {
      type: 'text',
      placeholder: tags.length ? '' : 'タグを足す',
      'aria-label': 'タグを足す',
      spellcheck: 'false',
      onkeydown: (e) => {
        if ((e.key === 'Enter' || e.key === ',') && !isComposingKey(e)) {
          e.preventDefault()
          addTag()
        } else if (e.key === 'Backspace' && !tagInput.value && tags.length) {
          set({ tags: tags.slice(0, -1) })
        }
      },
      onblur: () => addTag(),
    })
    const addTag = () => {
      const v = tagInput.value.trim().replace(/^#/, '')
      if (!v) return
      tagInput.value = ''
      if (!tags.includes(v)) set({ tags: [...tags, v] })
    }
    const updated = props.updated_at != null ? String(props.updated_at) : c.mtime ? formatDateTime(new Date(c.mtime)) : 'まだ保存していない'
    // 枠つきの 2 列の表: 公開・状態／種類・タグ／URL の名前・更新
    const row = (label, ...dd) => h('div', null, h('dt', null, label), h('dd', null, dd))
    add(box,
      h(
        'dl.meta',
        null,
        row(
          '公開',
          h('button.switch', { role: 'switch', 'aria-checked': String(publish), 'aria-label': 'このノートを公開する', onclick: () => set({ publish: !publish }) }),
          h('span', null, publish ? 'する' : 'しない'),
        ),
        row('状態', text('status', { placeholder: '種・芽・花など', list: app.garden.usedValues('status') })),
        row('種類', text('type', { placeholder: 'メモ・概念・人物など', list: app.garden.usedValues('type') })),
        row(
          'タグ',
          h(
            'div.tagline',
            null,
            tags.map((t) =>
              h('span.tagchip', null, '#' + t, h('button', { 'aria-label': `タグ ${t} を外す`, onclick: () => set({ tags: tags.filter((x) => x !== t) }) }, '×')),
            ),
            tagInput,
          ),
        ),
        row('URL の名前', text('name', { mono: true, placeholder: slugFromTitle(c.title) })),
        row('更新', h('span.mono', null, updated)),
      ),
    )

    const images = app.currentImages()
    const others = Object.keys(props).filter((k) => !KNOWN.has(k))
    const sub = h('div.subrow')
    if (images.length) {
      const pub = images.filter((i) => i.isPublic).length
      add(sub, 
        h('span', null, `写真 ${images.length} 枚・公開する写真 ${pub} 枚`),
        pub < images.length ? h('button.linkbtn', { onclick: () => app.setAllImagesPublic(true) }, 'すべて公開する写真にする') : null,
        pub > 0 ? h('button.linkbtn', { onclick: () => app.setAllImagesPublic(false) }, 'すべて非公開に戻す') : null,
      )
    }
    add(sub, 
      h('span.grow'),
      h('button.linkbtn', { onclick: () => this.editYaml() }, others.length ? `ほかの項目（${others.length}）` : '項目を足す'),
      h('button.linkbtn', { onclick: () => app.togglePin() }, app.isPinned(c.title) ? 'ピン留めを外す' : 'ピン留めする'),
    )
    add(box, sub)
  }

  /** メタ情報を、テキスト（YAML）のまま直す */
  editYaml() {
    const app = this.app
    const c = app.current
    const area = h('textarea.field', { style: { height: '260px' }, spellcheck: 'false', 'aria-label': 'メタ情報（YAML）' })
    area.value = c.yamlText ?? ''
    const msg = h('span.grow')
    const pop = openPop([
      h('header', null, h('h1', null, 'メタ情報をテキストで直す')),
      h('div.content', null, h('p.note-small', null, 'ノートの頭に書かれる YAML です。項目は自由に足せます。公開の印は publish、公開する写真は public_images です。'), area),
      h(
        'footer',
        null,
        msg,
        h('button.btn', { onclick: () => pop.close() }, 'やめる'),
        h(
          'button.btn.accent',
          {
            onclick: () => {
              const text = area.value.replace(/\s+$/, '')
              const { error } = readProps(text)
              if (error) {
                msg.textContent = '読めない: ' + error
                msg.classList.add('propserror')
                return
              }
              c.yamlText = text === '' && c.yamlText == null ? null : text
              app.markDirty()
              pop.close()
              this.metaChanged()
            },
          },
          'これにする',
        ),
      ),
    ])
    area.focus()
  }

  renderRelated() {
    const app = this.app
    const c = app.current
    const box = clear(this.related)
    if (!c || c.draft || !app.garden.get(c.path)) return
    const rel = app.garden.related(c.path)
    const card = (note, how) =>
      h('button.card', { onclick: () => app.openNote(note.path) }, how ? h('span.how', null, how) : null, h('span.name', null, note.title), h('span.text', null, note.excerpt))
    const missing = (m) => h('button.card.is-missing', { onclick: () => app.openTitle(m.title) }, h('span.how', null, 'まだ無いノート'), h('span.name', null, m.title))
    // 区切りの線のあとに、小さな見出し「関連ノート」と、つながり方ごとのカード
    add(box, h('h2', null, '関連ノート'))
    if (rel.links.length || rel.missing.length) {
      add(box,
        h(
          'section',
          null,
          h('h3', null, 'リンク'),
          h(
            'div.cards',
            null,
            rel.links.map((l) => card(l.note, l.out && l.back ? '↔ 互いにリンク' : l.back ? '← ここへのリンク' : '')),
            rel.missing.map(missing),
          ),
        ),
      )
    }
    for (const g of rel.groups) {
      const label = (g.kind === 'tag' && !g.note ? '#' : '') + g.title
      const head = g.note
        ? h('button', { onclick: () => app.openNote(g.note.path) }, label)
        : g.kind === 'tag'
          ? h('button', { onclick: () => app.openTag(g.title) }, label)
          : h('button.is-missing', { onclick: () => app.openTitle(g.title) }, label)
      add(box, h('section', null, h('h3', null, '「', head, '」につながるノート'), h('div.cards', null, g.items.map((n) => card(n, '')))))
    }
    if (!box.querySelector('section')) {
      add(box, h('section', null, h('p.note-small', null, 'まだ、つながっているノートはありません。本文で [[ と打つと、ほかのノートへリンクできます。')))
    }
  }
}

export { toast }
