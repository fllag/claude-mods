// O Canteiro, o app do mod semana para o Mac: o mesmo painel do /semana numa
// janela própria, que fica no Dock e se atualiza sozinha a cada 15 minutos,
// sem o Claude aberto.
//
// O app já se chamou Semana. A pasta de dados, o identificador e o nome da
// janela salva seguem com esse nome, para quem atualiza não perder nada.
//
// As reuniões vêm do Calendário do Mac (EventKit), no formato que o mod já
// entende. O Basecamp é lido pelo buscar.mjs, com as funções do mod, e o
// desenho sai do painel.mjs, que a página carrega. Monte com instalar.sh.
import AppKit
import EventKit
import WebKit

let QUINZE_MINUTOS: TimeInterval = 15 * 60
let SEMANAS_PARA_TRAS = 4
let SEMANAS_PARA_FRENTE = 52
let pasta = FileManager.default.homeDirectoryForCurrentUser
  .appendingPathComponent("Library/Application Support/Semana", isDirectory: true)

/// Um texto como literal de JavaScript.
func literal(_ texto: String) -> String {
  let dados = (try? JSONSerialization.data(withJSONObject: texto, options: .fragmentsAllowed)) ?? Data("\"\"".utf8)
  return String(decoding: dados, as: UTF8.self)
}

/// O que deu certo e errado na última leitura, para entender um problema depois.
func registrar(_ linhas: [String]) {
  let texto = ([ISO8601DateFormatter().string(from: Date())] + linhas).joined(separator: "\n") + "\n"
  try? texto.write(to: pasta.appendingPathComponent("registro.log"), atomically: true, encoding: .utf8)
}

// MARK: - Página

/// Serve a pasta web do app como semana://app/, para a página poder importar o painel.mjs.
final class Recursos: NSObject, WKURLSchemeHandler {
  let raiz: URL
  init(raiz: URL) { self.raiz = raiz.standardizedFileURL }

  func webView(_ webView: WKWebView, start tarefa: WKURLSchemeTask) {
    guard let url = tarefa.request.url else { return }
    let caminho = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
    let arquivo = raiz.appendingPathComponent(caminho).standardizedFileURL
    guard arquivo.path.hasPrefix(raiz.path + "/"), let dados = try? Data(contentsOf: arquivo) else {
      tarefa.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist))
      return
    }
    let tipos = ["html": "text/html", "js": "text/javascript", "mjs": "text/javascript", "css": "text/css", "svg": "image/svg+xml"]
    let tipo = tipos[arquivo.pathExtension] ?? "application/octet-stream"
    let resposta = HTTPURLResponse(
      url: url, statusCode: 200, httpVersion: "HTTP/1.1",
      headerFields: ["Content-Type": "\(tipo); charset=utf-8", "Cache-Control": "no-store"])!
    tarefa.didReceive(resposta)
    tarefa.didReceive(dados)
    tarefa.didFinish()
  }

  func webView(_ webView: WKWebView, stop tarefa: WKURLSchemeTask) {}
}

// MARK: - Agenda

final class Agenda {
  let loja = EKEventStore()

  var calendario: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = .current
    c.firstWeekday = 1
    return c
  }

  private func formato(_ padrao: String) -> DateFormatter {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = .current
    f.dateFormat = padrao
    return f
  }
  private lazy var dia = formato("yyyy-MM-dd")
  private lazy var horario = formato("yyyy-MM-dd'T'HH:mm:ssXXXXX")

  var temAcesso: Bool { EKEventStore.authorizationStatus(for: .event) == .fullAccess }

  /// Pede acesso na primeira vez; depois responde na hora.
  func acesso(_ pronto: @escaping (Bool) -> Void) {
    switch EKEventStore.authorizationStatus(for: .event) {
    case .fullAccess:
      pronto(true)
    case .notDetermined:
      loja.requestFullAccessToEvents { ok, _ in
        DispatchQueue.main.async {
          if ok { self.loja.reset() }
          pronto(ok)
        }
      }
    default:
      pronto(false)
    }
  }

  func todas() -> [EKCalendar] {
    loja.calendars(for: .event).sorted { ($0.source.title, $0.title) < ($1.source.title, $1.title) }
  }

  /// As agendas que entram: as que a pessoa marcou no menu ou, até ela marcar, as do Google.
  func escolhidas() -> [EKCalendar] {
    let todas = todas()
    if let ids = UserDefaults.standard.array(forKey: "agendas") as? [String] {
      return todas.filter { ids.contains($0.calendarIdentifier) }
    }
    return Agenda.padrao(todas, doMac: loja.defaultCalendarForNewEvents)
  }

  /**
   O mod lê só a agenda principal do Google, e o app começa igual. No Mac, ela
   é a agenda do Google onde o Calendário cria eventos novos; sem isso, a que
   tem o e-mail da conta no nome. Sem nenhuma das duas, valem as editáveis da
   conta Google; sem conta Google, as editáveis de qualquer conta. As outras
   se marcam no menu Ver, Agendas.
   */
  static func padrao(_ todas: [EKCalendar], doMac: EKCalendar?) -> [EKCalendar] {
    let editaveis = todas.filter { $0.allowsContentModifications && $0.type != .birthday && $0.type != .subscription }
    let google = editaveis.filter { cal in
      let fonte = cal.source.title.lowercased()
      return fonte.contains("google") || fonte.contains("gmail") || cal.title.lowercased().hasSuffix("@gmail.com")
        || (cal.type == .calDAV && fonte.contains("@") && !fonte.contains("icloud"))
    }
    if let doMac, google.contains(where: { $0.calendarIdentifier == doMac.calendarIdentifier }) { return [doMac] }
    let comEmail = google.filter { $0.title.contains("@") }
    if !comEmail.isEmpty { return comEmail }
    if !google.isEmpty { return google }
    return editaveis
  }

  /// O domingo da semana pedida, à meia-noite: 0 é a de hoje.
  func domingo(deslocamento: Int) -> Date {
    let cal = calendario
    let hoje = cal.startOfDay(for: Date())
    let diaDaSemana = cal.component(.weekday, from: hoje)
    let esteDomingo = cal.date(byAdding: .day, value: 1 - diaDaSemana, to: hoje)!
    return cal.date(byAdding: .day, value: 7 * deslocamento, to: esteDomingo)!
  }

  /// Os eventos dos 7 dias a partir de `domingo`, no formato do Google Calendar.
  func eventos(domingo: Date, agendas: [EKCalendar]) -> [[String: Any]] {
    guard !agendas.isEmpty, let fim = calendario.date(byAdding: .day, value: 7, to: domingo) else { return [] }
    let filtro = loja.predicateForEvents(withStart: domingo, end: fim, calendars: agendas)
    return loja.events(matching: filtro).map(comoGoogle)
  }

  private func comoGoogle(_ e: EKEvent) -> [String: Any] {
    var bruto: [String: Any] = ["id": e.eventIdentifier ?? e.calendarItemIdentifier, "summary": e.title ?? ""]
    if e.status == .canceled { bruto["status"] = "cancelled" }
    if e.isAllDay {
      bruto["start"] = ["date": dia.string(from: e.startDate)]
      bruto["end"] = ["date": dia.string(from: e.endDate)]
    } else {
      bruto["start"] = ["dateTime": horario.string(from: e.startDate)]
      bruto["end"] = ["dateTime": horario.string(from: e.endDate)]
    }
    if let convidados = e.attendees, !convidados.isEmpty {
      bruto["attendees"] = convidados.map { p -> [String: Any] in
        [
          "self": p.isCurrentUser,
          "resource": p.participantType == .room || p.participantType == .resource,
          "responseStatus": p.participantStatus == .declined ? "declined" : "accepted",
        ]
      }
    }
    return bruto
  }
}

// MARK: - Basecamp e montagem da semana

struct Falha: Error { let texto: String }

final class Leitor {
  let script: URL
  init(script: URL) { self.script = script }

  private lazy var node: String? = Leitor.acharNode()

  /// O Node.js de quem usa Homebrew, Volta ou, pelo shell de login, nvm, fnm e asdf.
  static func acharNode() -> String? {
    let home = NSHomeDirectory()
    let candidatos = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "\(home)/.volta/bin/node", "\(home)/.local/bin/node"]
    if let achado = candidatos.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) { return achado }
    let shell = Process()
    shell.executableURL = URL(fileURLWithPath: "/bin/zsh")
    shell.arguments = ["-lc", "command -v node"]
    let saida = Pipe()
    shell.standardOutput = saida
    shell.standardError = FileHandle.nullDevice
    guard (try? shell.run()) != nil else { return nil }
    let dados = saida.fileHandleForReading.readDataToEndOfFile()
    shell.waitUntilExit()
    let caminho = String(decoding: dados, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    return FileManager.default.isExecutableFile(atPath: caminho) ? caminho : nil
  }

  /// Lê a semana fora da thread principal e responde nela.
  func ler(deslocamento: Int, agenda: [String: Any], pronto: @escaping (Result<String, Falha>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      let resultado = self.rodar(deslocamento: deslocamento, agenda: agenda)
      DispatchQueue.main.async { pronto(resultado) }
    }
  }

  private func rodar(deslocamento: Int, agenda: [String: Any]) -> Result<String, Falha> {
    guard let node else {
      return .failure(Falha(texto: "Não achei o Node.js. Instale com brew install node e abra o Canteiro de novo."))
    }
    let processo = Process()
    processo.executableURL = URL(fileURLWithPath: node)
    processo.arguments = [script.path, "--deslocamento", String(deslocamento)]
    processo.currentDirectoryURL = pasta
    var ambiente = ProcessInfo.processInfo.environment
    let home = NSHomeDirectory()
    // Aberto pelo Finder, o app não tem o PATH do terminal: é aqui que mora a CLI do Basecamp.
    ambiente["PATH"] = ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", ambiente["PATH"] ?? ""]
      .joined(separator: ":")
    ambiente["NODE_NO_WARNINGS"] = "1"
    processo.environment = ambiente

    let entrada = Pipe(), saida = Pipe(), erro = Pipe()
    processo.standardInput = entrada
    processo.standardOutput = saida
    processo.standardError = erro
    do {
      try processo.run()
    } catch {
      return .failure(Falha(texto: "Não consegui rodar o Node.js (\(error.localizedDescription))."))
    }

    let json = (try? JSONSerialization.data(withJSONObject: agenda)) ?? Data("{}".utf8)
    DispatchQueue.global().async {
      try? entrada.fileHandleForWriting.write(contentsOf: json)
      try? entrada.fileHandleForWriting.close()
    }
    var textoDoErro = Data()
    let grupo = DispatchGroup()
    grupo.enter()
    DispatchQueue.global().async {
      textoDoErro = erro.fileHandleForReading.readDataToEndOfFile()
      grupo.leave()
    }
    // A primeira leitura do histórico do Basecamp leva perto de um minuto; mais que quatro é travamento.
    let limite = DispatchWorkItem { if processo.isRunning { processo.terminate() } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 240, execute: limite)

    let dados = saida.fileHandleForReading.readDataToEndOfFile()
    processo.waitUntilExit()
    grupo.wait()
    limite.cancel()

    let texto = String(decoding: dados, as: UTF8.self)
    if processo.terminationStatus == 0, texto.hasPrefix("{") { return .success(texto) }
    let motivo = String(decoding: textoDoErro, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    return .failure(Falha(texto: motivo.isEmpty
      ? "A leitura parou no meio (código \(processo.terminationStatus)). Tente atualizar de novo."
      : String(motivo.prefix(300))))
  }
}

// MARK: - App

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  var janela: NSWindow!
  var web: WKWebView!
  let agenda = Agenda()
  var leitor: Leitor!

  var deslocamento = 0
  var lendo = false
  var deNovo = false
  var paginaPronta = false
  /// A última leitura de cada semana, para trocar de semana sem esperar.
  var lidas: [Int: String] = [:]
  var lidaEm: Date?
  var relogio: Timer?
  let menuDeAgendas = NSMenu(title: "Agendas")

  func applicationDidFinishLaunching(_ aviso: Notification) {
    signal(SIGPIPE, SIG_IGN)
    try? FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
    leitor = Leitor(script: Bundle.main.resourceURL!.appendingPathComponent("buscar.mjs"))
    // A última leitura aparece na hora; a nova chega em seguida.
    if let salva = try? String(contentsOf: pasta.appendingPathComponent("ultima.json"), encoding: .utf8) { lidas[0] = salva }

    montarMenu()
    montarJanela()

    relogio = Timer.scheduledTimer(withTimeInterval: QUINZE_MINUTOS, repeats: true) { [weak self] _ in self?.atualizar() }
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(acordou), name: NSWorkspace.didWakeNotification, object: nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  @objc func acordou() { atualizar() }

  // Fechar a janela só a esconde: o app segue atualizando, e o ícone no Dock a traz de volta.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    sender.orderOut(nil)
    return false
  }

  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    mostrarJanela()
    return true
  }

  @objc func mostrarJanela() {
    janela.makeKeyAndOrderFront(nil)
    if let lidaEm, Date().timeIntervalSince(lidaEm) > QUINZE_MINUTOS { atualizar() }
  }

  func montarJanela() {
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(Recursos(raiz: Bundle.main.resourceURL!.appendingPathComponent("web")), forURLScheme: "semana")
    config.userContentController.add(self, name: "semana")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self

    janela = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 600, height: 860),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered, defer: false)
    janela.title = "Canteiro"
    janela.titlebarAppearsTransparent = true
    janela.backgroundColor = NSColor(name: nil) { aparencia in
      aparencia.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(srgbRed: 0x1E / 255, green: 0x30 / 255, blue: 0x45 / 255, alpha: 1)
        : .white
    }
    janela.minSize = NSSize(width: 380, height: 420)
    janela.contentView = web
    janela.delegate = self
    janela.isReleasedWhenClosed = false
    janela.center()
    janela.setFrameUsingName("Semana")
    janela.setFrameAutosaveName("Semana")
    janela.makeKeyAndOrderFront(nil)
    web.load(URLRequest(url: URL(string: "semana://app/index.html")!))
  }

  // MARK: Página ↔ app

  func js(_ codigo: String) {
    guard paginaPronta else { return }
    web.evaluateJavaScript(codigo, completionHandler: nil)
  }

  func enviarEstado() { js("estado({deslocamento: \(deslocamento), lendo: \(lendo)})") }

  func userContentController(_ controle: WKUserContentController, didReceive mensagem: WKScriptMessage) {
    guard let corpo = mensagem.body as? [String: Any], let acao = corpo["acao"] as? String else { return }
    switch acao {
    case "pronto":
      paginaPronta = true
      if let lida = lidas[deslocamento] { js("mostrar(\(lida))") }
      enviarEstado()
      if lidaEm == nil || Date().timeIntervalSince(lidaEm!) > QUINZE_MINUTOS { atualizar() }
    case "atualizar":
      atualizar()
    case "semana":
      if let valor = corpo["valor"] as? Int { irPara(valor) }
    case "abrir":
      if let texto = corpo["url"] as? String, let url = URL(string: texto), url.scheme == "https" { NSWorkspace.shared.open(url) }
    default:
      break
    }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    paginaPronta = false
    webView.reload()
  }

  func webView(_ webView: WKWebView, decidePolicyFor acao: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = acao.request.url, url.scheme != "semana" else { return decisionHandler(.allow) }
    // Um link do painel (Basecamp, agenda) abre no navegador, não dentro do app.
    if url.scheme == "https" { NSWorkspace.shared.open(url) }
    decisionHandler(.cancel)
  }

  // MARK: Leitura

  func irPara(_ valor: Int) {
    deslocamento = max(-SEMANAS_PARA_TRAS, min(SEMANAS_PARA_FRENTE, valor))
    if let lida = lidas[deslocamento] { js("mostrar(\(lida))") } else { js("esperar()") }
    enviarEstado()
    atualizar()
  }

  @objc func atualizar() {
    // Uma leitura por vez: o que chegar no meio relê, no fim, a semana aberta.
    if lendo {
      deNovo = true
      return
    }
    lendo = true
    enviarEstado()
    let semanas = deslocamento

    agenda.acesso { [weak self] ok in
      guard let self else { return }
      var entrada: [String: Any] = [:]
      var registro: [String] = ["semana \(semanas)"]
      if !ok {
        entrada["aviso"] = "Não consegui ler o Calendário do Mac. Libere o Canteiro em Ajustes do Sistema, Privacidade e Segurança, Calendários, e atualize."
        registro.append("agenda: sem acesso (\(EKEventStore.authorizationStatus(for: .event).rawValue))")
      } else {
        let escolhidas = self.agenda.escolhidas()
        let ids = Set(escolhidas.map(\.calendarIdentifier))
        let doMac = self.agenda.loja.defaultCalendarForNewEvents?.calendarIdentifier
        for cal in self.agenda.todas() {
          let marca = ids.contains(cal.calendarIdentifier) ? "[x]" : "[ ]"
          let padrao = cal.calendarIdentifier == doMac ? " | padrão do Mac" : ""
          registro.append("agenda: \(marca) \(cal.title) | conta \(cal.source.title) | tipo \(cal.type.rawValue) | editável \(cal.allowsContentModifications)\(padrao)")
        }
        if escolhidas.isEmpty {
          entrada["aviso"] = "Não achei sua agenda do Google no Calendário do Mac. Adicione a conta em Ajustes do Sistema, Contas de Internet, ou marque uma agenda no menu Ver, Agendas."
        }
        let eventos = self.agenda.eventos(domingo: self.agenda.domingo(deslocamento: semanas), agendas: escolhidas)
        entrada["events"] = eventos
        registro.append("eventos: \(eventos.count)")
      }

      self.leitor.ler(deslocamento: semanas, agenda: entrada) { resultado in
        self.lendo = false
        switch resultado {
        case .success(let json):
          registro.append("leitura: ok")
          self.lidas[semanas] = json
          if semanas == 0 {
            try? json.write(to: pasta.appendingPathComponent("ultima.json"), atomically: true, encoding: .utf8)
            self.lidaEm = Date()
          }
          if semanas == self.deslocamento { self.js("mostrar(\(json))") }
        case .failure(let falha):
          registro.append("leitura: \(falha.texto)")
          if semanas == self.deslocamento { self.js("falhou(\(literal(falha.texto)))") }
        }
        registrar(registro)
        self.enviarEstado()
        if self.deNovo {
          self.deNovo = false
          self.atualizar()
        }
      }
    }
  }

  // MARK: Menus

  @objc func semanaAnterior() { irPara(deslocamento - 1) }
  @objc func semanaDeHoje() { irPara(0) }
  @objc func proximaSemana() { irPara(deslocamento + 1) }

  func montarMenu() {
    let barra = NSMenu()

    let app = NSMenu()
    app.addItem(withTitle: "Sobre o Canteiro", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Ocultar o Canteiro", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Ocultar Outros", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
      .keyEquivalentModifierMask = [.command, .option]
    app.addItem(withTitle: "Mostrar Tudo", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Encerrar o Canteiro", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    adicionar(app, titulo: "Canteiro", em: barra)

    let ver = NSMenu(title: "Ver")
    ver.addItem(withTitle: "Atualizar", action: #selector(atualizar), keyEquivalent: "r").target = self
    ver.addItem(.separator())
    ver.addItem(withTitle: "Semana Anterior", action: #selector(semanaAnterior), keyEquivalent: "[").target = self
    ver.addItem(withTitle: "Semana de Hoje", action: #selector(semanaDeHoje), keyEquivalent: "t").target = self
    ver.addItem(withTitle: "Próxima Semana", action: #selector(proximaSemana), keyEquivalent: "]").target = self
    ver.addItem(.separator())
    let agendas = ver.addItem(withTitle: "Agendas", action: nil, keyEquivalent: "")
    menuDeAgendas.delegate = self
    agendas.submenu = menuDeAgendas
    adicionar(ver, titulo: "Ver", em: barra)

    let janelaMenu = NSMenu(title: "Janela")
    janelaMenu.addItem(withTitle: "Minimizar", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    janelaMenu.addItem(withTitle: "Fechar", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    janelaMenu.addItem(.separator())
    janelaMenu.addItem(withTitle: "Canteiro", action: #selector(mostrarJanela), keyEquivalent: "1").target = self
    adicionar(janelaMenu, titulo: "Janela", em: barra)

    NSApp.mainMenu = barra
  }

  private func adicionar(_ menu: NSMenu, titulo: String, em barra: NSMenu) {
    let item = NSMenuItem(title: titulo, action: nil, keyEquivalent: "")
    item.submenu = menu
    barra.addItem(item)
  }

  /// As agendas do Calendário do Mac, por conta, com as que entram marcadas.
  func menuNeedsUpdate(_ menu: NSMenu) {
    guard menu === menuDeAgendas else { return }
    menu.removeAllItems()
    guard agenda.temAcesso else {
      menu.addItem(withTitle: "Sem acesso ao Calendário", action: nil, keyEquivalent: "").isEnabled = false
      menu.addItem(withTitle: "Abrir Ajustes de Privacidade…", action: #selector(abrirPrivacidade), keyEquivalent: "").target = self
      return
    }
    let escolhidas = Set(agenda.escolhidas().map(\.calendarIdentifier))
    var conta: String?
    for cal in agenda.todas() {
      if cal.source.title != conta {
        if conta != nil { menu.addItem(.separator()) }
        conta = cal.source.title
        menu.addItem(withTitle: cal.source.title, action: nil, keyEquivalent: "").isEnabled = false
      }
      let item = menu.addItem(withTitle: cal.title, action: #selector(alternarAgenda(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = cal.calendarIdentifier
      item.state = escolhidas.contains(cal.calendarIdentifier) ? .on : .off
      item.indentationLevel = 1
    }
  }

  @objc func alternarAgenda(_ item: NSMenuItem) {
    guard let id = item.representedObject as? String else { return }
    var ids = Set(agenda.escolhidas().map(\.calendarIdentifier))
    if ids.contains(id) { ids.remove(id) } else { ids.insert(id) }
    UserDefaults.standard.set(Array(ids), forKey: "agendas")
    atualizar()
  }

  @objc func abrirPrivacidade() {
    NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars")!)
  }
}

let aplicativo = NSApplication.shared
let delegado = App()
aplicativo.delegate = delegado
aplicativo.setActivationPolicy(.regular)
aplicativo.run()
