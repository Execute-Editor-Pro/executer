cmake_minimum_required(VERSION 3.22.1)
project(executor_native LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# Build options to keep APK small, fast & 100% offline on Android arm64-v8a
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

find_library(log-lib log)
find_library(android-lib android)

# 1. Existing Whisper JNI (unchanged)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp ${CMAKE_CURRENT_BINARY_DIR}/whisper_build)

add_library(whisper_jni SHARED
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper_jni.cpp
)

target_include_directories(whisper_jni PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp/include
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp/ggml/include
)

target_compile_options(whisper_jni PRIVATE -O3 -fvisibility=hidden -Wall)

target_link_libraries(whisper_jni
    whisper
    ${log-lib}
    ${android-lib}
)

# 2. RIFE v4.6 AI Optical Flow JNI (ncnn + Vulkan GPU)
set(NCNN_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/ncnn-android-vulkan/${ANDROID_ABI}")
if(EXISTS "${NCNN_ROOT}/lib/cmake/ncnn/ncnnConfig.cmake")
    set(ncnn_DIR "${NCNN_ROOT}/lib/cmake/ncnn")
    find_package(ncnn REQUIRED)

    add_library(executor_rife SHARED
        ${CMAKE_CURRENT_SOURCE_DIR}/rife_jni.cpp
    )

    target_compile_options(executor_rife PRIVATE -O3 -fvisibility=hidden -Wall)

    target_link_libraries(executor_rife
        ncnn
        ${log-lib}
        ${android-lib}
    )
endif()
