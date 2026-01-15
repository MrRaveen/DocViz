#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use bollard::Docker;
use bollard::query_parameters::{ListContainersOptions, LogsOptions};
use std::collections::HashMap;
use futures_util::StreamExt;

fn connect_docker() -> Result<Docker, String> {
    Docker::connect_with_unix_defaults()
        .map_err(|e| format!("Connection error: {}", e))
}

#[tauri::command]
async fn get_docker_containers() -> Result<String, String> {
    let docker = connect_docker()?;
    let filters = HashMap::<String, Vec<String>>::new();
    let options = Some(ListContainersOptions {
        all: true,
        filters: Some(filters),
        ..Default::default()
    });
    let containers = docker.list_containers(options).await
        .map_err(|e| format!("List error: {}", e))?;
    Ok(serde_json::to_string(&containers).unwrap_or("[]".to_string()))
}

#[tauri::command]
async fn get_container_logs(id: String, since: i64) -> Result<String, String> {
    let docker = connect_docker()?;
    
    let options = Some(LogsOptions {
        stdout: true, 
        stderr: true, 
        tail: if since > 0 { "all".to_string() } else { "200".to_string() },
        // FIX: Cast the i64 timestamp to i32 as required by this library version
        since: since as i32, 
        ..Default::default()
    });

    let mut stream = docker.logs(&id, options);
    let mut logs = String::new();
    while let Some(log_result) = stream.next().await {
        if let Ok(log_output) = log_result { logs.push_str(&log_output.to_string()); }
    }
    Ok(logs)
}

#[tauri::command]
async fn start_container(id: String) -> Result<(), String> {
    let docker = connect_docker()?;
    docker.start_container(&id, None).await
        .map_err(|e| format!("Start error: {}", e))
}

#[tauri::command]
async fn stop_container(id: String) -> Result<(), String> {
    let docker = connect_docker()?;
    docker.stop_container(&id, None).await
        .map_err(|e| format!("Stop error: {}", e))
}

#[tauri::command]
async fn restart_container(id: String) -> Result<(), String> {
    let docker = connect_docker()?;
    docker.restart_container(&id, None).await
        .map_err(|e| format!("Restart error: {}", e))
}

#[tauri::command]
async fn stop_all_containers() -> Result<String, String> {
    let docker = connect_docker()?;
    let mut filters = HashMap::new();
    filters.insert("status".to_string(), vec!["running".to_string()]);
    
    let options = Some(ListContainersOptions {
        all: false,
        filters: Some(filters),
        ..Default::default()
    });

    let containers = docker.list_containers(options).await
        .map_err(|e| format!("List error: {}", e))?;

    let mut stopped_count = 0;
    for c in containers {
        if let Some(id) = c.id {
            let _ = docker.stop_container(&id, None).await;
            stopped_count += 1;
        }
    }
    Ok(format!("Stopped {} containers", stopped_count))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_docker_containers, 
            get_container_logs,
            start_container,
            stop_container,
            restart_container,
            stop_all_containers
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}