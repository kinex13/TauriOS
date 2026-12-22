#[test]
fn nbu_exchange_rates() {
    tauri::async_runtime::block_on(async {
        let rates = reqwest::Client::new()
            .get("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json")
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Vec<serde_json::Value>>()
            .await
            .unwrap();
        assert!(!rates.is_empty());
    });
}
