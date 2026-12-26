import Foundation
import Security

struct KeychainError: Error {
    let status: OSStatus
}

// A key for a service, by default the device key for the runner's server: a Keychain generic password
// that stays on this phone
struct KeyStore {
    var service = "run.plansays.server"
    var account = "device-key"
    // Its name up to version 1.0.1, when the app was called openRun
    var oldService: String? = "org.openrun.server"

    static func named(_ name: String) -> KeyStore? {
        switch name {
        case "server": KeyStore()
        case "intervals": KeyStore(service: "run.plansays.intervals", account: "access", oldService: nil)
        default: nil
        }
    }

    private var identity: [String: Any] { identity(of: service) }

    private func identity(of service: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    // Before every use, as nothing says which comes first after an update
    private func takeOverOldKey() throws {
        guard let oldService else { return }
        let old = identity(of: oldService) as CFDictionary
        var status = SecItemUpdate(old, [kSecAttrService as String: service] as CFDictionary)
        // A key under the new name is the later one
        if status == errSecDuplicateItem { status = SecItemDelete(old) }
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainError(status: status)
        }
    }

    func get() throws -> String? {
        try takeOverOldKey()
        var query = identity
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
        guard let data = item as? Data, let key = String(data: data, encoding: .utf8) else {
            throw KeychainError(status: errSecDecode)
        }
        return key
    }

    func set(_ key: String) throws {
        try takeOverOldKey()
        let data = Data(key.utf8)
        let update = SecItemUpdate(identity as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if update == errSecSuccess { return }
        guard update == errSecItemNotFound else { throw KeychainError(status: update) }
        var add = identity
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    // Succeeds when there is no key
    func delete() throws {
        try takeOverOldKey()
        let status = SecItemDelete(identity as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainError(status: status)
        }
    }
}
